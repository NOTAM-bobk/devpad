import { one } from "./db";
import { newId, slugify } from "./util";

/** Return a URL-safe slug for a project name, adding -2, -3… when the slug is taken. */
export async function uniqueSlug(db: D1Database, name: string): Promise<string> {
  const base = slugify(name);
  let candidate = base;
  for (let suffix = 2; suffix < 500; suffix += 1) {
    const existing = await one<{ id: string }>(db, "SELECT id FROM projects WHERE slug = ?", candidate);
    if (!existing) return candidate;
    candidate = `${base}-${suffix}`;
  }
  return `${base}-${newId().slice(0, 8)}`;
}
