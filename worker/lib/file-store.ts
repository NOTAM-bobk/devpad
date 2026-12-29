// Uploaded files live in D1 as BLOB chunks. That keeps the app deployable with
// only the D1 binding, so no R2 subscription is needed on the Cloudflare
// account. Each chunk stays far below the D1 row size limit, and files up to
// the 10 MB upload cap are still stored, streamed, and deleted in full.

export const FILE_CHUNK_BYTES = 256 * 1024;

// Chunk rows per D1 batch. Keeps each round trip small for large uploads.
const CHUNKS_PER_BATCH = 8;

export function countFileChunks(sizeBytes: number): number {
  return Math.max(1, Math.ceil(sizeBytes / FILE_CHUNK_BYTES));
}

/** INSERT statements for the chunk rows of one file, in order. */
export function chunkInsertStatements(db: D1Database, resourceId: string, bytes: Uint8Array): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = [];
  for (let offset = 0, index = 0; offset < bytes.byteLength; offset += FILE_CHUNK_BYTES, index += 1) {
    statements.push(
      db
        .prepare("INSERT INTO file_chunks (resource_id, idx, data) VALUES (?, ?, ?)")
        .bind(resourceId, index, bytes.subarray(offset, offset + FILE_CHUNK_BYTES)),
    );
  }
  return statements;
}

/** Store file bytes as chunk rows. The matching `resources` row must exist first. */
export async function putFileChunks(db: D1Database, resourceId: string, bytes: Uint8Array): Promise<void> {
  const statements = chunkInsertStatements(db, resourceId, bytes);
  for (let start = 0; start < statements.length; start += CHUNKS_PER_BATCH) {
    await db.batch(statements.slice(start, start + CHUNKS_PER_BATCH));
  }
}

function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (Array.isArray(value)) return Uint8Array.from(value as number[]);
  if (typeof value === "string") return new TextEncoder().encode(value);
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
