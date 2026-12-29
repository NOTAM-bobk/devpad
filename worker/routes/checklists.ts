import { Hono } from "hono";
import { z } from "zod";
import { all, one, run, touchProject } from "../lib/db";
import { ApiError, notFound, parseJson } from "../lib/http";
import {
  mapChecklist,
  mapChecklistItem,
  type ChecklistItemRow,
  type ChecklistRow,
} from "../lib/mappers";
import { newId, nowIso } from "../lib/util";
import { getProject } from "../lib/workspace";

const checklists = new Hono<{ Bindings: Env }>();

const checklistCreateSchema = z.object({
  title: z.string().trim().min(1, "Give the checklist a title.").max(80, "Keep the title under 80 characters."),
});
const checklistUpdateSchema = z.object({
  title: z.string().trim().min(1, "Give the checklist a title.").max(80, "Keep the title under 80 characters."),
});
const itemCreateSchema = z.object({
  label: z.string().trim().min(1, "Write the task text.").max(300, "Keep a task under 300 characters."),
  parent_id: z.string().nullable().optional(),
});
const itemUpdateSchema = z.object({
  label: z.string().trim().min(1, "Write the task text.").max(300, "Keep a task under 300 characters.").optional(),
  is_done: z.boolean().optional(),
});
const moveSchema = z.object({ direction: z.enum(["up", "down", "left", "right"]) });

async function getChecklist(db: D1Database, id: string): Promise<ChecklistRow | null> {
  return one<ChecklistRow>(db, "SELECT * FROM checklists WHERE id = ?", id);
}

async function getItem(db: D1Database, id: string): Promise<ChecklistItemRow | null> {
  return one<ChecklistItemRow>(db, "SELECT * FROM checklist_items WHERE id = ?", id);
}

checklists.post("/projects/:projectId/checklists", async (c) => {
  const db = c.env.DB;
  const projectId = c.req.param("projectId");
  if (!(await getProject(db, projectId))) throw notFound("Project");
  const body = await parseJson(c.req.raw, checklistCreateSchema);
  const maxRow = await one<{ max: number }>(
    db,
    "SELECT COALESCE(MAX(position), 0) AS max FROM checklists WHERE project_id = ?",
    projectId,
  );
  const id = newId();
  const timestamp = nowIso();
  await run(
    db,
    "INSERT INTO checklists (id, project_id, title, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    id,
    projectId,
    body.title,
    Number(maxRow?.max ?? 0) + 1,
    timestamp,
    timestamp,
  );
  await touchProject(db, projectId, timestamp);
  const row = await getChecklist(db, id);
  return c.json({ checklist: row ? { ...mapChecklist(row), items: [] } : null }, 201);
});

checklists.patch("/checklists/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const checklist = await getChecklist(db, id);
  if (!checklist) throw notFound("Checklist");
  const body = await parseJson(c.req.raw, checklistUpdateSchema);
  const timestamp = nowIso();
  await run(db, "UPDATE checklists SET title = ?, updated_at = ? WHERE id = ?", body.title, timestamp, id);
  await touchProject(db, checklist.project_id, timestamp);
  const updated = await getChecklist(db, id);
  return c.json({ checklist: updated ? mapChecklist(updated) : null });
});

checklists.delete("/checklists/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const checklist = await getChecklist(db, id);
  if (!checklist) throw notFound("Checklist");
  const timestamp = nowIso();
  await db.batch([
    db.prepare("DELETE FROM checklist_items WHERE checklist_id = ?").bind(id),
    db.prepare("DELETE FROM checklists WHERE id = ?").bind(id),
    db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").bind(timestamp, checklist.project_id),
  ]);
  return c.json({ ok: true });
});

checklists.post("/checklists/:id/items", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const checklist = await getChecklist(db, id);
  if (!checklist) throw notFound("Checklist");
  const body = await parseJson(c.req.raw, itemCreateSchema);

  let parentId: string | null = null;
  if (body.parent_id) {
    const parent = await getItem(db, body.parent_id);
    if (!parent || parent.checklist_id !== id) throw notFound("Parent task");
    if (parent.parent_id) throw new ApiError(400, "Sub-tasks can only be one level deep.");
    parentId = parent.id;
  }

  const maxRow = parentId
    ? await one<{ max: number }>(
        db,
        "SELECT COALESCE(MAX(sort_order), 0) AS max FROM checklist_items WHERE checklist_id = ? AND parent_id = ?",
        id,
        parentId,
      )
    : await one<{ max: number }>(
        db,
        "SELECT COALESCE(MAX(sort_order), 0) AS max FROM checklist_items WHERE checklist_id = ? AND parent_id IS NULL",
        id,
      );

  const itemId = newId();
  const timestamp = nowIso();
  await run(
    db,
    `INSERT INTO checklist_items (id, checklist_id, parent_id, label, is_done, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, ?, ?, ?)`,
    itemId,
    id,
    parentId,
    body.label,
    Number(maxRow?.max ?? 0) + 1,
    timestamp,
    timestamp,
  );
  await run(db, "UPDATE checklists SET updated_at = ? WHERE id = ?", timestamp, id);
  await touchProject(db, checklist.project_id, timestamp);
  const row = await getItem(db, itemId);
  return c.json({ item: row ? { ...mapChecklistItem(row), children: [] } : null }, 201);
});

checklists.patch("/checklist-items/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const item = await getItem(db, id);
  if (!item) throw notFound("Task");
  const checklist = await getChecklist(db, item.checklist_id);
  if (!checklist) throw notFound("Checklist");
  const body = await parseJson(c.req.raw, itemUpdateSchema);

  const sets: string[] = [];
  const values: unknown[] = [];
  if (body.label !== undefined) {
    sets.push("label = ?");
    values.push(body.label);
  }
  if (body.is_done !== undefined) {
    sets.push("is_done = ?");
    values.push(body.is_done ? 1 : 0);
  }
  const timestamp = nowIso();
  if (sets.length > 0) {
    sets.push("updated_at = ?");
    values.push(timestamp);
    await db.batch([
      db
        .prepare(`UPDATE checklist_items SET ${sets.join(", ")} WHERE id = ?`)
        .bind(...values, id),
      db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").bind(timestamp, checklist.project_id),
    ]);
  }
  const updated = await getItem(db, id);
  return c.json({ item: updated ? mapChecklistItem(updated) : null });
});

checklists.delete("/checklist-items/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const item = await getItem(db, id);
  if (!item) throw notFound("Task");
  const checklist = await getChecklist(db, item.checklist_id);
  const timestamp = nowIso();
  const statements: D1PreparedStatement[] = [
    db.prepare("DELETE FROM checklist_items WHERE parent_id = ?").bind(id),
    db.prepare("DELETE FROM checklist_items WHERE id = ?").bind(id),
  ];
  if (checklist) statements.push(db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").bind(timestamp, checklist.project_id));
  await db.batch(statements);
  return c.json({ ok: true });
});

checklists.post("/checklist-items/:id/move", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const item = await getItem(db, id);
  if (!item) throw notFound("Task");
  const checklist = await getChecklist(db, item.checklist_id);
  if (!checklist) throw notFound("Checklist");
  const body = await parseJson(c.req.raw, moveSchema);

  const siblings = item.parent_id
    ? await all<ChecklistItemRow>(
        db,
        "SELECT * FROM checklist_items WHERE checklist_id = ? AND parent_id = ? ORDER BY sort_order, created_at",
        item.checklist_id,
        item.parent_id,
      )
    : await all<ChecklistItemRow>(
        db,
        "SELECT * FROM checklist_items WHERE checklist_id = ? AND parent_id IS NULL ORDER BY sort_order, created_at",
        item.checklist_id,
      );

  const index = siblings.findIndex((entry) => entry.id === id);
  const offset = body.direction === "up" || body.direction === "left" ? -1 : 1;
  const swapIndex = index + offset;

  if (index >= 0 && swapIndex >= 0 && swapIndex < siblings.length) {
    const reordered = [...siblings];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(swapIndex, 0, moved);
    const timestamp = nowIso();
    await db.batch([
      ...reordered.map((entry, order) =>
        db.prepare("UPDATE checklist_items SET sort_order = ?, updated_at = ? WHERE id = ?").bind(order + 1, timestamp, entry.id),
      ),
      db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").bind(timestamp, checklist.project_id),
    ]);
  }
  return c.json({ ok: true });
});

/** Used by the seed/export helpers. */
export async function listChecklistRows(db: D1Database, projectId: string): Promise<ChecklistRow[]> {
  return all<ChecklistRow>(db, "SELECT * FROM checklists WHERE project_id = ? ORDER BY position, created_at", projectId);
}

export default checklists;
