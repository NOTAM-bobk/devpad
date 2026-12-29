import { Hono } from "hono";
import { z } from "zod";
import { INBOX_HINTS, type InboxHint } from "../../shared/types";
import { all, one, run, touchProject } from "../lib/db";
import { ApiError, clientIdField, notFound, parseJson } from "../lib/http";
import { mapChecklist, mapInboxItem, type ChecklistRow, type ColumnRow, type InboxRow } from "../lib/mappers";
import { firstLineTitle, isHttpUrl, newId, nowIso, truncate } from "../lib/util";

const inbox = new Hono<{ Bindings: Env }>();

function inferHint(content: string): InboxHint {
  const trimmed = content.trim();
  if (isHttpUrl(trimmed)) return "link";
  if (trimmed.includes("```") || /^(system\s+)?prompt\b/i.test(trimmed)) return "prompt";
  if (/^(idea|feature)\b/i.test(trimmed)) return "idea";
  if (/^[-*]\s*\[[ x]\]/i.test(trimmed)) return "task";
  return "note";
}

const createSchema = z.object({
  id: clientIdField,
  project_id: z.string().nullable().optional(),
  content: z.string().trim().min(1, "Write something to capture.").max(20000, "Keep a capture under 20,000 characters."),
  item_type_hint: z.enum(INBOX_HINTS).optional(),
});

const updateSchema = z.object({
  content: z.string().trim().min(1, "Write something to capture.").max(20000, "Keep a capture under 20,000 characters.").optional(),
  item_type_hint: z.enum(INBOX_HINTS).optional(),
});

const convertSchema = z.object({
  type: z.enum(["idea", "prompt", "card", "checklist"]),
  project_id: z.string().optional(),
  column_id: z.string().optional(),
  milestone_id: z.string().nullable().optional(),
  checklist_id: z.string().nullable().optional(),
  new_checklist_id: clientIdField,
  idea_id: clientIdField,
  prompt_id: clientIdField,
  card_id: clientIdField,
  checklist_item_id: clientIdField,
});

async function getInboxItem(db: D1Database, id: string) {
  const row = await one<InboxRow>(db, "SELECT * FROM inbox_items WHERE id = ?", id);
  return row ? mapInboxItem(row) : null;
}

inbox.get("/inbox", async (c) => {
  const rows = await all<InboxRow>(
    c.env.DB,
    "SELECT * FROM inbox_items WHERE project_id IS NULL ORDER BY created_at DESC",
  );
  return c.json({ items: rows.map(mapInboxItem) });
});

inbox.post("/inbox", async (c) => {
  const db = c.env.DB;
  const body = await parseJson(c.req.raw, createSchema);
  let projectId: string | null = body.project_id ?? null;
  if (projectId) {
    const project = await one<{ id: string }>(db, "SELECT id FROM projects WHERE id = ?", projectId);
    if (!project) throw notFound("Project");
  } else {
    projectId = null;
  }

  const id = body.id ?? newId();
  const timestamp = nowIso();
  const hint = body.item_type_hint ?? inferHint(body.content);
  await run(
    db,
    "INSERT INTO inbox_items (id, project_id, content, item_type_hint, created_at) VALUES (?, ?, ?, ?, ?)",
    id,
    projectId,
    body.content,
    hint,
    timestamp,
  );
  if (projectId) await touchProject(db, projectId, timestamp);

  const item = await getInboxItem(db, id);
  return c.json({ item }, 201);
});

inbox.patch("/inbox/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const existing = await getInboxItem(db, id);
  if (!existing) throw notFound("Inbox item");

  const body = await parseJson(c.req.raw, updateSchema);
  const nextContent = body.content ?? existing.content;
  const nextHint = body.item_type_hint ?? existing.item_type_hint;
  if (body.content !== undefined || body.item_type_hint !== undefined) {
    await run(db, "UPDATE inbox_items SET content = ?, item_type_hint = ? WHERE id = ?", nextContent, nextHint, id);
    if (existing.project_id) await touchProject(db, existing.project_id, nowIso());
  }
  return c.json({ item: await getInboxItem(db, id) });
});

inbox.delete("/inbox/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const existing = await getInboxItem(db, id);
  if (!existing) throw notFound("Inbox item");
  await run(db, "DELETE FROM inbox_items WHERE id = ?", id);
  if (existing.project_id) await touchProject(db, existing.project_id, nowIso());
  return c.json({ ok: true });
});

inbox.post("/inbox/:id/convert", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const existing = await getInboxItem(db, id);
  if (!existing) throw notFound("Inbox item");

  const body = await parseJson(c.req.raw, convertSchema);
  const projectId = existing.project_id ?? body.project_id;
  if (!projectId) throw new ApiError(400, "Choose a project before converting this capture.");
  const project = await one<{ id: string }>(db, "SELECT id FROM projects WHERE id = ?", projectId);
  if (!project) throw notFound("Project");

  const timestamp = nowIso();
  const content = existing.content.trim();
  const title = firstLineTitle(content, 90);
  let created: unknown;

  if (body.type === "idea") {
    const ideaId = body.idea_id ?? newId();
    await run(
      db,
      `INSERT INTO ideas (id, project_id, title, description_md, priority, effort, status, promoted_card_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'nice', 'M', 'open', NULL, ?, ?)`,
      ideaId,
      projectId,
      title,
      content,
      timestamp,
      timestamp,
    );
    created = { id: ideaId, title };
  } else if (body.type === "prompt") {
    const promptId = body.prompt_id ?? newId();
    await run(
      db,
      `INSERT INTO prompts (id, project_id, title, body, tags, target_tool, version, parent_prompt_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, '[]', '', 1, NULL, ?, ?)`,
      promptId,
      projectId,
      title,
      content,
      timestamp,
      timestamp,
    );
    created = { id: promptId, title };
  } else if (body.type === "card") {
    let column: ColumnRow | null = null;
    if (body.column_id) {
      column =
        (await one<ColumnRow>(
          db,
          "SELECT * FROM board_columns WHERE id = ? AND project_id = ?",
          body.column_id,
          projectId,
        )) ?? null;
      if (!column) throw notFound("Column");
    } else {
      column = await one<ColumnRow>(
        db,
        "SELECT * FROM board_columns WHERE project_id = ? ORDER BY position, created_at LIMIT 1",
        projectId,
      );
      if (!column) throw new ApiError(409, "This project has no board columns yet.");
    }

    let milestoneId: string | null = null;
    if (body.milestone_id) {
      const milestone = await one<{ id: string }>(
        db,
        "SELECT id FROM milestones WHERE id = ? AND project_id = ?",
        body.milestone_id,
        projectId,
      );
      if (!milestone) throw notFound("Milestone");
      milestoneId = milestone.id;
    }

    const maxRow = await one<{ max: number }>(
      db,
      "SELECT COALESCE(MAX(position), 0) AS max FROM kanban_cards WHERE column_id = ?",
      column.id,
    );
    const cardId = body.card_id ?? newId();
    await run(
      db,
      `INSERT INTO kanban_cards (id, project_id, column_id, milestone_id, title, description_md, position, tags, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)`,
      cardId,
      projectId,
      column.id,
      milestoneId,
      title,
      content,
      Number(maxRow?.max ?? 0) + 1,
      timestamp,
      timestamp,
    );
    created = { id: cardId, title };
  } else {
    let checklistId: string | null = body.checklist_id ?? null;
    if (checklistId) {
      const checklist = await one<ChecklistRow>(
        db,
        "SELECT * FROM checklists WHERE id = ? AND project_id = ?",
        checklistId,
        projectId,
      );
      if (!checklist) throw notFound("Checklist");
      checklistId = checklist.id;
    } else if (body.new_checklist_id) {
      const positionRow = await one<{ max: number }>(
        db,
        "SELECT COALESCE(MAX(position), 0) AS max FROM checklists WHERE project_id = ?",
        projectId,
      );
      const newChecklistId = body.new_checklist_id;
      await run(
        db,
        "INSERT INTO checklists (id, project_id, title, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        newChecklistId,
        projectId,
        "Tasks",
        Number(positionRow?.max ?? 0) + 1,
        timestamp,
        timestamp,
      );
      checklistId = newChecklistId;
    } else {
      const first = await one<ChecklistRow>(
        db,
        "SELECT * FROM checklists WHERE project_id = ? ORDER BY position, created_at LIMIT 1",
        projectId,
      );
      if (first) {
        checklistId = first.id;
      } else {
        const positionRow = await one<{ max: number }>(
          db,
          "SELECT COALESCE(MAX(position), 0) AS max FROM checklists WHERE project_id = ?",
          projectId,
        );
        const newChecklistId = newId();
        await run(
          db,
          "INSERT INTO checklists (id, project_id, title, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
          newChecklistId,
          projectId,
          "Tasks",
          Number(positionRow?.max ?? 0) + 1,
          timestamp,
          timestamp,
        );
        checklistId = newChecklistId;
      }
    }

    const maxRow = await one<{ max: number }>(
      db,
      "SELECT COALESCE(MAX(sort_order), 0) AS max FROM checklist_items WHERE checklist_id = ? AND parent_id IS NULL",
      checklistId,
    );
    const itemId = body.checklist_item_id ?? newId();
    const label = truncate(content.replace(/\s+/g, " "), 160);
    await run(
      db,
      `INSERT INTO checklist_items (id, checklist_id, parent_id, label, is_done, sort_order, created_at, updated_at)
       VALUES (?, ?, NULL, ?, 0, ?, ?, ?)`,
      itemId,
      checklistId,
      label,
      Number(maxRow?.max ?? 0) + 1,
      timestamp,
      timestamp,
    );
    const checklistRow = await one<ChecklistRow>(db, "SELECT * FROM checklists WHERE id = ?", checklistId);
    created = { id: itemId, label, checklist: checklistRow ? mapChecklist(checklistRow) : null };
  }

  await run(db, "DELETE FROM inbox_items WHERE id = ?", id);
  await touchProject(db, projectId, timestamp);

  return c.json({ converted: created, type: body.type, project_id: projectId, inbox_id: id });
});

export default inbox;
