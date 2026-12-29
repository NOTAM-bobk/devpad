// Thin helpers around the D1 binding.

export async function one<T>(db: D1Database, sql: string, ...params: unknown[]): Promise<T | null> {
  const row = await db
    .prepare(sql)
    .bind(...params)
    .first<T>();
  return row ?? null;
}

export async function all<T>(db: D1Database, sql: string, ...params: unknown[]): Promise<T[]> {
  const result = await db
    .prepare(sql)
    .bind(...params)
    .all<T>();
  return result.results ?? [];
}

export async function run(db: D1Database, sql: string, ...params: unknown[]): Promise<D1Result> {
  return db
    .prepare(sql)
    .bind(...params)
    .run();
}

/** Mark a project as just changed so dashboard ordering and "last updated" stay accurate. */
export async function touchProject(db: D1Database, projectId: string, timestamp: string): Promise<void> {
  await run(db, "UPDATE projects SET updated_at = ? WHERE id = ?", timestamp, projectId);
}
