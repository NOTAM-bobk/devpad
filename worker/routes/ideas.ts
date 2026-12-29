import { Hono } from "hono";
import { z } from "zod";
import { EFFORTS, PRIORITIES } from "../../shared/types";
import { all, one, run, touchProject } from "../lib/db";
import { ApiError, clientIdField, notFound, parseJson } from "../lib/http";
import { mapCard, mapIdea, type CardRow, type ColumnRow, type IdeaRow, type MilestoneRow } from "../lib/mappers";
import { newId, nowIso } from "../lib/util";
import { getProject } from "../lib/workspace";

const ideas = new Hono<{ Bindings: Env }>();

const createSchema = z.object({
  id: clientIdField,
  title: z.string().trim().min(1, "Give the idea a title.").max(160, "Keep the title under 160 characters."),
  description_md: z.string().max(20000, "Keep the notes under 20,000 characters.").optional(),
  priority: z.enum(PRIORITIES).optional(),
  effort: z.enum(EFFORTS).optional(),
});

const updateSchema = z.object({
  title: z.string().trim().min(1, "Give the idea a title.").max(160, "Keep the title under 160 characters.").optional(),
  description_md: z.string().max(20000, "Keep the notes under 20,000 characters.").optional(),
  priority: z.enum(PRIORITIES).optional(),
  effort: z.enum(EFFORTS).optional(),
  status: z.enum(["open", "done", "dropped"]).optional(),
});

const promoteSchema = z.object({
  column_id: z.string().optional(),
  milestone_id: z.string().nullable().optional(),
  card_id: clientIdField,
});

async function getIdea(db: D1Database, id: string) {
  const row = await one<IdeaRow>(db, "SELECT * FROM ideas WHERE id = ?", id);
  return row ? mapIdea(row) : null;
}

ideas.post("/projects/:projectId/ideas", async (c) => {
  const db = c.env.DB;
  const projectId = c.req.param("projectId");
  const project = await getProject(db, projectId);
  if (!project) throw notFound("Project");

  const body = await parseJson(c.req.raw, createSchema);
  const id = body.id ?? newId();
  const timestamp = nowIso();
  await run(
    db,
    `INSERT INTO ideas (id, project_id, title, description_md, priority, effort, status, promoted_card_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'open', NULL, ?, ?)`,
    id,
    projectId,
    body.title,
    body.description_md ?? "",
    body.priority ?? "nice",
    body.effort ?? "M",
    timestamp,
    timestamp,
  );
  await touchProject(db, projectId, timestamp);
  return c.json({ idea: await getIdea(db, id) }, 201);
});

ideas.patch("/ideas/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const existing = await getIdea(db, id);
  if (!existing) throw notFound("Idea");

  const body = await parseJson(c.req.raw, updateSchema);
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
  if (body.priority !== undefined) {
    sets.push("priority = ?");
    values.push(body.priority);
  }
  if (body.effort !== undefined) {
    sets.push("effort = ?");
    values.push(body.effort);
  }
  if (body.status !== undefined) {
    let nextStatus: string = body.status;
    // Reopening an idea that is still linked to a board card puts it back "on the board".
    if (body.status === "open" && existing.promoted_card_id) {
      const linkedCard = await one<{ id: string }>(db, "SELECT id FROM kanban_cards WHERE id = ?", existing.promoted_card_id);
      if (linkedCard) nextStatus = "promoted";
    }
    sets.push("status = ?");
    values.push(nextStatus);
  }

  const timestamp = nowIso();
  if (sets.length > 0) {
    sets.push("updated_at = ?");
    values.push(timestamp);
    await run(db, `UPDATE ideas SET ${sets.join(", ")} WHERE id = ?`, ...values, id);
    await touchProject(db, existing.project_id, timestamp);
  }
  return c.json({ idea: await getIdea(db, id) });
});

ideas.post("/ideas/:id/promote", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const idea = await getIdea(db, id);
  if (!idea) throw notFound("Idea");

  if (idea.promoted_card_id) {
    const existingCard = await one<{ id: string }>(db, "SELECT id FROM kanban_cards WHERE id = ?", idea.promoted_card_id);
    if (existingCard) throw new ApiError(409, "This idea is already on the board.");
  }

  const body = await parseJson(c.req.raw, promoteSchema);
  const columns = await all<ColumnRow>(
    db,
    "SELECT * FROM board_columns WHERE project_id = ? ORDER BY position, created_at",
    idea.project_id,
  );
  if (columns.length === 0) throw new ApiError(409, "Add a board column before promoting ideas.");

  let column: ColumnRow | undefined;
  if (body.column_id) {
    column = columns.find((entry) => entry.id === body.column_id);
    if (!column) throw notFound("Column");
  } else {
    // Default: the second open column ("Next up" on a fresh board), else the first open column, else the first column.
    const open = columns.filter((entry) => Number(entry.is_done) === 0);
    column = open[1] ?? open[0] ?? columns[0];
  }

  let milestoneId: string | null = null;
  if (body.milestone_id !== undefined) {
    if (body.milestone_id !== null) {
      const milestone = await one<MilestoneRow>(
        db,
        "SELECT * FROM milestones WHERE id = ? AND project_id = ?",
        body.milestone_id,
        idea.project_id,
      );
      if (!milestone) throw notFound("Milestone");
      milestoneId = milestone.id;
    }
  } else {
    const firstMilestone = await one<MilestoneRow>(
      db,
      "SELECT * FROM milestones WHERE project_id = ? ORDER BY sort_order, created_at LIMIT 1",
      idea.project_id,
    );
    milestoneId = firstMilestone?.id ?? null;
  }

  const maxRow = await one<{ max: number }>(
    db,
    "SELECT COALESCE(MAX(position), 0) AS max FROM kanban_cards WHERE column_id = ?",
    column.id,
  );
  const cardId = body.card_id ?? newId();
  const timestamp = nowIso();
  const tags = idea.priority === "must" ? ["must-have"] : [];

  await db.batch([
    db
      .prepare(
        `INSERT INTO kanban_cards (id, project_id, column_id, milestone_id, title, description_md, position, tags, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        cardId,
        idea.project_id,
        column.id,
        milestoneId,
        idea.title,
        idea.description_md,
        Number(maxRow?.max ?? 0) + 1,
        JSON.stringify(tags),
        timestamp,
        timestamp,
      ),
    db
      .prepare("UPDATE ideas SET status = 'promoted', promoted_card_id = ?, updated_at = ? WHERE id = ?")
      .bind(cardId, timestamp, idea.id),
    db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").bind(timestamp, idea.project_id),
  ]);

  const cardRow = await one<CardRow>(db, "SELECT * FROM kanban_cards WHERE id = ?", cardId);
  return c.json(
    {
      idea: await getIdea(db, id),
      card: cardRow ? mapCard(cardRow) : null,
      column_id: column.id,
      column_name: column.name,
      milestone_id: milestoneId,
    },
    201,
  );
});

ideas.delete("/ideas/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const existing = await getIdea(db, id);
  if (!existing) throw notFound("Idea");
  await run(db, "DELETE FROM ideas WHERE id = ?", id);
  await touchProject(db, existing.project_id, nowIso());
  return c.json({ ok: true });
});

export default ideas;
