// Uploaded files live in D1 as BLOB chunks. That keeps the app deployable with
// only the D1 binding, so no R2 subscription is needed on the Cloudflare
// account. Each chunk stays far below the D1 row size limit, and files up to
// the 10 MB upload cap are still stored, streamed, and deleted in full.

export const FILE_CHUNK_BYTES = 256 * 1024;

// Statements per D1 batch. Keeps each round trip small for large uploads.
const STATEMENTS_PER_BATCH = 8;

export interface StoredFileInput {
  id: string;
  projectId: string;
  title: string;
  key: string;
  mimeType: string;
  createdAt: string;
}

export function countFileChunks(sizeBytes: number): number {
  return Math.max(1, Math.ceil(sizeBytes / FILE_CHUNK_BYTES));
}

/** Statements that create a file resource row and its chunks, in order. */
export function fileInsertStatements(db: D1Database, file: StoredFileInput, bytes: Uint8Array): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO resources (id, project_id, kind, title, url_or_path, mime_type, size_bytes, created_at)
         VALUES (?, ?, 'file', ?, ?, ?, ?, ?)`,
      )
      .bind(file.id, file.projectId, file.title, file.key, file.mimeType, bytes.byteLength, file.createdAt),
  ];
  for (let offset = 0, index = 0; offset < bytes.byteLength; offset += FILE_CHUNK_BYTES, index += 1) {
    statements.push(
      db
        .prepare("INSERT INTO file_chunks (resource_id, idx, data) VALUES (?, ?, ?)")
        .bind(file.id, index, bytes.subarray(offset, offset + FILE_CHUNK_BYTES)),
    );
  }
  return statements;
}

/** Store a file resource and its chunks. Removes both when any batch fails. */
export async function createStoredFile(db: D1Database, file: StoredFileInput, bytes: Uint8Array): Promise<void> {
  const statements = fileInsertStatements(db, file, bytes);
  try {
    for (let start = 0; start < statements.length; start += STATEMENTS_PER_BATCH) {
      await db.batch(statements.slice(start, start + STATEMENTS_PER_BATCH));
    }
  } catch (error) {
    await db
      .batch([
        db.prepare("DELETE FROM file_chunks WHERE resource_id = ?").bind(file.id),
        db.prepare("DELETE FROM resources WHERE id = ?").bind(file.id),
      ])
      .catch(() => undefined);
    throw error;
  }
}

/** True when every chunk is stored and the chunk bytes add up to the recorded size. */
export async function hasCompleteFile(db: D1Database, resourceId: string, sizeBytes: number): Promise<boolean> {
  const row = await db
    .prepare("SELECT COUNT(*) AS chunks, COALESCE(SUM(LENGTH(data)), 0) AS bytes FROM file_chunks WHERE resource_id = ?")
    .bind(resourceId)
    .first<{ chunks: number; bytes: number }>();
  return (row?.chunks ?? 0) === countFileChunks(sizeBytes) && (row?.bytes ?? 0) === sizeBytes;
}

function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (Array.isArray(value)) return Uint8Array.from(value as number[]);
  throw new Error("Unexpected file chunk type.");
}

/** Stream a stored file chunk by chunk, in order. */
export function readFileChunks(db: D1Database, resourceId: string, sizeBytes: number): ReadableStream<Uint8Array> {
  const total = countFileChunks(sizeBytes);
  let next = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (next >= total) {
        controller.close();
        return;
      }
      const index = next;
      next += 1;
      const row = await db
        .prepare("SELECT data FROM file_chunks WHERE resource_id = ? AND idx = ?")
        .bind(resourceId, index)
        .first<{ data: unknown }>();
      if (!row) {
        controller.error(new Error(`File chunk ${index} is missing for resource ${resourceId}.`));
        return;
      }
      controller.enqueue(toBytes(row.data));
    },
  });
}
