import { Hono } from "hono";
import { z } from "zod";
import { all, one, run, touchProject } from "../lib/db";
import { ApiError, clientIdField, emptyToNull, notFound, parseJson } from "../lib/http";
import { mapCard, mapColumn, mapMilestone, type CardRow, type ColumnRow, type MilestoneRow } from "../lib/mappers";
import { cleanTagList, isValidDateOnly, newId, nowIso } from "../lib/util";
import { getProject } from "../lib/workspace";

const roadmap = new Hono<{ Bindings: Env }>();

const dateField = z
  .string()
  .trim()
  .refine((value) => value === "" || isValidDateOnly(value), "Use a date in YYYY-MM-DD format.")
  .nullable()
  .optional();

const columnCreateSchema = z.object({
  id: clientIdField,
  name: z.string().trim().min(1, "Give the column a name.").max(40, "Keep the column name under 40 characters."),
});
const columnUpdateSchema = z.object({
  name: z.string().trim().min(1, "Give the column a name.").max(40, "Keep the column name under 40 characters.").optional(),
  is_done: z.boolean().optional(),
});
const moveSchema = z.object({ direction: z.enum(["left", "right", "up", "down"]) });

const milestoneCreateSchema = z.object({
  id: clientIdField,
  title: z.string().trim().min(1, "Give the milestone a title.").max(80, "Keep the title under 80 characters."),
  description: z.string().trim().max(2000, "Keep the description under 2000 characters.").optional(),
  start_date: dateField,
  target_date: dateField,
});
const milestoneUpdateSchema = z.object({
  title: z.string().trim().min(1, "Give the milestone a title.").max(80, "Keep the title under 80 characters.").optional(),
  description: z.string().trim().max(2000, "Keep the description under 2000 characters.").optional(),
  start_date: dateField,
  target_date: dateField,
});
const orderSchema = z.object({ ids: z.array(z.string()).max(200) });

const cardCreateSchema = z.object({
  id: clientIdField,
  title: z.string().trim().min(1, "Give the card a title.").max(160, "Keep the title under 160 characters."),
  description_md: z.string().max(20000, "Keep the description under 20,000 characters.").optional(),
  column_id: z.string().optional(),
  milestone_id: z.string().nullable().optional(),
  tags: z.array(z.string()).max(20, "Use 20 tags or fewer.").optional(),
});
const cardUpdateSchema = z.object({
  title: z.string().trim().min(1, "Give the card a title.").max(160, "Keep the title under 160 characters.").optional(),
  description_md: z.string().max(20000, "Keep the description under 20,000 characters.").optional(),
  column_id: z.string().optional(),
  milestone_id: z.string().nullable().optional(),
  tags: z.array(z.string()).max(20, "Use 20 tags or fewer.").optional(),
});
const reorderSchema = z.object({
  cards: z
    .array(
      z.object({
        id: z.string(),
        column_id: z.string(),
        position: z.number().finite(),
      }),
    )
    .max(500, "Too many cards in one move."),
});

async function getColumn(db: D1Database, id: string): Promise<ColumnRow | null> {
  return one<ColumnRow>(db, "SELECT * FROM board_columns WHERE id = ?", id);
}

async function getMilestone(db: D1Database, id: string): Promise<MilestoneRow | null> {
  return one<MilestoneRow>(db, "SELECT * FROM milestones WHERE id = ?", id);
}

async function getCard(db: D1Database, id: string): Promise<CardRow | null> {
  return one<CardRow>(db, "SELECT * FROM kanban_cards WHERE id = ?", id);
}

async function orderedColumns(db: D1Database, projectId: string): Promise<ColumnRow[]> {
  return all<ColumnRow>(
    db,
    "SELECT * FROM board_columns WHERE project_id = ? ORDER BY position, created_at",
    projectId,
  );
}

/* ---------------------------------- Columns --------------------------------- */

roadmap.post("/projects/:projectId/columns", async (c) => {
  const db = c.env.DB;
  const projectId = c.req.param("projectId");
  if (!(await getProject(db, projectId))) throw notFound("Project");
  const body = await parseJson(c.req.raw, columnCreateSchema);
  const maxRow = await one<{ max: number }>(
    db,
    "SELECT COALESCE(MAX(position), 0) AS max FROM board_columns WHERE project_id = ?",
    projectId,
  );
  const id = body.id ?? newId();
  const timestamp = nowIso();
  await run(
    db,
    "INSERT INTO board_columns (id, project_id, name, position, is_done, created_at) VALUES (?, ?, ?, ?, 0, ?)",
    id,
    projectId,
    body.name,
    Number(maxRow?.max ?? 0) + 1,
    timestamp,
  );
  await touchProject(db, projectId, timestamp);
  const column = await getColumn(db, id);
  return c.json({ column: column ? mapColumn(column) : null }, 201);
});

roadmap.patch("/columns/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const column = await getColumn(db, id);
  if (!column) throw notFound("Column");
  const body = await parseJson(c.req.raw, columnUpdateSchema);
  const sets: string[] = [];
  const values: unknown[] = [];
  if (body.name !== undefined) {
    sets.push("name = ?");
    values.push(body.name);
  }
  if (body.is_done !== undefined) {
    sets.push("is_done = ?");
    values.push(body.is_done ? 1 : 0);
  }
  if (sets.length > 0) {
    await run(db, `UPDATE board_columns SET ${sets.join(", ")} WHERE id = ?`, ...values, id);
    await touchProject(db, column.project_id, nowIso());
  }
  const updated = await getColumn(db, id);
  return c.json({ column: updated ? mapColumn(updated) : null });
});

roadmap.post("/columns/:id/move", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const column = await getColumn(db, id);
  if (!column) throw notFound("Column");
  const body = await parseJson(c.req.raw, moveSchema);
  const columns = await orderedColumns(db, column.project_id);
  const index = columns.findIndex((entry) => entry.id === id);
  const offset = body.direction === "left" || body.direction === "up" ? -1 : 1;
  const swapIndex = index + offset;
  if (index >= 0 && swapIndex >= 0 && swapIndex < columns.length) {
    const timestamp = nowIso();
    await db.batch([
      db.prepare("UPDATE board_columns SET position = ? WHERE id = ?").bind(swapIndex + 1, columns[index].id),
      db.prepare("UPDATE board_columns SET position = ? WHERE id = ?").bind(index + 1, columns[swapIndex].id),
      db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").bind(timestamp, column.project_id),
    ]);
  }
  return c.json({ columns: (await orderedColumns(db, column.project_id)).map(mapColumn) });
});

roadmap.delete("/columns/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const column = await getColumn(db, id);
  if (!column) throw notFound("Column");
  const columns = await orderedColumns(db, column.project_id);
  if (columns.length <= 1) throw new ApiError(409, "A board needs at least one column.");
  const index = columns.findIndex((entry) => entry.id === id);
  const neighbor = columns[index - 1] ?? columns[index + 1];

  const neighborMax = await one<{ max: number }>(
    db,
    "SELECT COALESCE(MAX(position), 0) AS max FROM kanban_cards WHERE column_id = ?",
    neighbor.id,
  );
  const cardsToMove = await all<{ id: string }>(
    db,
    "SELECT id FROM kanban_cards WHERE column_id = ? ORDER BY position, created_at",
    id,
  );
  const timestamp = nowIso();
  const statements: D1PreparedStatement[] = cardsToMove.map((card, cardIndex) =>
    db
      .prepare("UPDATE kanban_cards SET column_id = ?, position = ?, updated_at = ? WHERE id = ?")
      .bind(neighbor.id, Number(neighborMax?.max ?? 0) + cardIndex + 1, timestamp, card.id),
  );
  statements.push(db.prepare("DELETE FROM board_columns WHERE id = ?").bind(id));
  statements.push(db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").bind(timestamp, column.project_id));
  await db.batch(statements);

  return c.json({ ok: true, moved_to: neighbor.id, moved_cards: cardsToMove.length });
});

/* -------------------------------- Milestones -------------------------------- */

roadmap.post("/projects/:projectId/milestones", async (c) => {
  const db = c.env.DB;
  const projectId = c.req.param("projectId");
  if (!(await getProject(db, projectId))) throw notFound("Project");
  const body = await parseJson(c.req.raw, milestoneCreateSchema);
  const startDate = emptyToNull(body.start_date);
  const targetDate = emptyToNull(body.target_date);
  if (startDate && targetDate && targetDate < startDate) {
    throw new ApiError(400, "The target date must be on or after the start date.");
  }
  const maxRow = await one<{ max: number }>(
    db,
    "SELECT COALESCE(MAX(sort_order), 0) AS max FROM milestones WHERE project_id = ?",
    projectId,
  );
  const id = body.id ?? newId();
  const timestamp = nowIso();
  await run(
    db,
    `INSERT INTO milestones (id, project_id, title, description, start_date, target_date, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    projectId,
    body.title,
    body.description ?? "",
    startDate,
    targetDate,
    Number(maxRow?.max ?? 0) + 1,
    timestamp,
    timestamp,
  );
  await touchProject(db, projectId, timestamp);
  const milestone = await getMilestone(db, id);
  return c.json({ milestone: milestone ? mapMilestone(milestone) : null }, 201);
});

roadmap.patch("/milestones/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const milestone = await getMilestone(db, id);
  if (!milestone) throw notFound("Milestone");
  const body = await parseJson(c.req.raw, milestoneUpdateSchema);

  const nextStart = body.start_date !== undefined ? emptyToNull(body.start_date) : milestone.start_date;
  const nextTarget = body.target_date !== undefined ? emptyToNull(body.target_date) : milestone.target_date;
  if (nextStart && nextTarget && nextTarget < nextStart) {
    throw new ApiError(400, "The target date must be on or after the start date.");
  }

  const sets: string[] = [];
  const values: unknown[] = [];
  if (body.title !== undefined) {
    sets.push("title = ?");
    values.push(body.title);
  }
  if (body.description !== undefined) {
    sets.push("description = ?");
    values.push(body.description);
  }
  if (body.start_date !== undefined) {
    sets.push("start_date = ?");
    values.push(nextStart);
  }
  if (body.target_date !== undefined) {
    sets.push("target_date = ?");
    values.push(nextTarget);
  }
  const timestamp = nowIso();
  if (sets.length > 0) {
    sets.push("updated_at = ?");
    values.push(timestamp);
    await run(db, `UPDATE milestones SET ${sets.join(", ")} WHERE id = ?`, ...values, id);
    await touchProject(db, milestone.project_id, timestamp);
  }
  const updated = await getMilestone(db, id);
  return c.json({ milestone: updated ? mapMilestone(updated) : null });
});

roadmap.delete("/milestones/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const milestone = await getMilestone(db, id);
  if (!milestone) throw notFound("Milestone");
  const timestamp = nowIso();
  await db.batch([
    db.prepare("UPDATE kanban_cards SET milestone_id = NULL, updated_at = ? WHERE milestone_id = ?").bind(timestamp, id),
    db.prepare("DELETE FROM milestones WHERE id = ?").bind(id),
    db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").bind(timestamp, milestone.project_id),
  ]);
  return c.json({ ok: true });
});

roadmap.put("/projects/:projectId/milestones/order", async (c) => {
  const db = c.env.DB;
  const projectId = c.req.param("projectId");
  const rows = await all<{ id: string }>(db, "SELECT id FROM milestones WHERE project_id = ?", projectId);
  const body = await parseJson(c.req.raw, orderSchema);
  const existing = new Set(rows.map((row) => row.id));
  if (body.ids.length !== existing.size || !body.ids.every((id) => existing.has(id))) {
    throw new ApiError(400, "The milestone order must list every milestone in this project once.");
  }
  const timestamp = nowIso();
  await db.batch([
    ...body.ids.map((id, index) =>
      db.prepare("UPDATE milestones SET sort_order = ?, updated_at = ? WHERE id = ?").bind(index + 1, timestamp, id),
    ),
    db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").bind(timestamp, projectId),
  ]);
  return c.json({ ok: true });
});

/* ---------------------------------- Cards ----------------------------------- */

roadmap.post("/projects/:projectId/cards", async (c) => {
  const db = c.env.DB;
  const projectId = c.req.param("projectId");
  if (!(await getProject(db, projectId))) throw notFound("Project");
  const body = await parseJson(c.req.raw, cardCreateSchema);

  let columnId = body.column_id;
  if (columnId) {
    const column = await getColumn(db, columnId);
    if (!column || column.project_id !== projectId) throw notFound("Column");
  } else {
    const first = await one<ColumnRow>(
      db,
      "SELECT * FROM board_columns WHERE project_id = ? ORDER BY position, created_at LIMIT 1",
      projectId,
    );
    if (!first) throw new ApiError(409, "This project has no board columns yet.");
    columnId = first.id;
  }

  let milestoneId: string | null = null;
  if (body.milestone_id) {
    const milestone = await getMilestone(db, body.milestone_id);
    if (!milestone || milestone.project_id !== projectId) throw notFound("Milestone");
    milestoneId = milestone.id;
  }

  const maxRow = await one<{ max: number }>(
    db,
    "SELECT COALESCE(MAX(position), 0) AS max FROM kanban_cards WHERE column_id = ?",
    columnId,
  );
  const id = body.id ?? newId();
  const timestamp = nowIso();
  await run(
    db,
    `INSERT INTO kanban_cards (id, project_id, column_id, milestone_id, title, description_md, position, tags, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    projectId,
    columnId,
    milestoneId,
    body.title,
    body.description_md ?? "",
    Number(maxRow?.max ?? 0) + 1,
    JSON.stringify(cleanTagList(body.tags)),
    timestamp,
    timestamp,
  );
  await touchProject(db, projectId, timestamp);
  const card = await getCard(db, id);
  return c.json({ card: card ? mapCard(card) : null }, 201);
});

roadmap.patch("/cards/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const card = await getCard(db, id);
  if (!card) throw notFound("Card");
  const body = await parseJson(c.req.raw, cardUpdateSchema);

  const sets: string[] = [];
  const values: unknown[] = [];

  if (body.title !== undefined) {
    sets.push("title = ?");
    values.push(body.title);
  }
  if (body.description_md !== undefined) {
    sets.push("description_md = ?");
    values.push(body.description_md);
  }
  if (body.tags !== undefined) {
    sets.push("tags = ?");
    values.push(JSON.stringify(cleanTagList(body.tags)));
  }
  if (body.milestone_id !== undefined) {
    if (body.milestone_id === null) {
      sets.push("milestone_id = ?");
      values.push(null);
    } else {
      const milestone = await getMilestone(db, body.milestone_id);
      if (!milestone || milestone.project_id !== card.project_id) throw notFound("Milestone");
      sets.push("milestone_id = ?");
      values.push(milestone.id);
    }
  }
  if (body.column_id !== undefined && body.column_id !== card.column_id) {
    const column = await getColumn(db, body.column_id);
    if (!column || column.project_id !== card.project_id) throw notFound("Column");
    const maxRow = await one<{ max: number }>(
      db,
      "SELECT COALESCE(MAX(position), 0) AS max FROM kanban_cards WHERE column_id = ?",
      column.id,
    );
    sets.push("column_id = ?");
    values.push(column.id);
    sets.push("position = ?");
    values.push(Number(maxRow?.max ?? 0) + 1);
  }

  const timestamp = nowIso();
  if (sets.length > 0) {
    sets.push("updated_at = ?");
    values.push(timestamp);
    await run(db, `UPDATE kanban_cards SET ${sets.join(", ")} WHERE id = ?`, ...values, id);
    await touchProject(db, card.project_id, timestamp);
  }
  const updated = await getCard(db, id);
  return c.json({ card: updated ? mapCard(updated) : null });
});

roadmap.delete("/cards/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const card = await getCard(db, id);
  if (!card) throw notFound("Card");
  const timestamp = nowIso();
  await db.batch([
    db.prepare("DELETE FROM kanban_cards WHERE id = ?").bind(id),
    db
      .prepare(
        `UPDATE ideas
         SET promoted_card_id = NULL,
             status = CASE WHEN status = 'promoted' THEN 'open' ELSE status END,
             updated_at = ?
         WHERE promoted_card_id = ?`,
      )
      .bind(timestamp, id),
    db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").bind(timestamp, card.project_id),
  ]);
  return c.json({ ok: true });
});

roadmap.post("/projects/:projectId/cards/reorder", async (c) => {
  const db = c.env.DB;
  const projectId = c.req.param("projectId");
  if (!(await getProject(db, projectId))) throw notFound("Project");
  const body = await parseJson(c.req.raw, reorderSchema);

  const columnRows = await all<{ id: string }>(db, "SELECT id FROM board_columns WHERE project_id = ?", projectId);
  const columnIds = new Set(columnRows.map((row) => row.id));
  const cardRows = await all<{ id: string }>(db, "SELECT id FROM kanban_cards WHERE project_id = ?", projectId);
  const cardIds = new Set(cardRows.map((row) => row.id));

  for (const entry of body.cards) {
    if (!columnIds.has(entry.column_id)) throw new ApiError(400, "A card was moved to a column outside this project.");
    if (!cardIds.has(entry.id)) throw new ApiError(400, "A card in this move does not belong to this project.");
  }

  if (body.cards.length > 0) {
    const timestamp = nowIso();
    await db.batch([
      ...body.cards.map((entry) =>
        db
          .prepare("UPDATE kanban_cards SET column_id = ?, position = ?, updated_at = ? WHERE id = ?")
          .bind(entry.column_id, entry.position, timestamp, entry.id),
      ),
      db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").bind(timestamp, projectId),
    ]);
  }
  return c.json({ ok: true });
});

export default roadmap;
