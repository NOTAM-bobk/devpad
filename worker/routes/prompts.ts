import { Hono } from "hono";
import { z } from "zod";
import type { Prompt } from "../../shared/types";
import { all, one, run, touchProject } from "../lib/db";
import { ApiError, notFound, parseJson } from "../lib/http";
import { mapPrompt, type PromptRow } from "../lib/mappers";
import { cleanTagList, newId, nowIso } from "../lib/util";
import { getProject } from "../lib/workspace";

const prompts = new Hono<{ Bindings: Env }>();

const createSchema = z.object({
  title: z.string().trim().min(1, "Give the prompt a title.").max(140, "Keep the title under 140 characters."),
  body: z.string().max(60000, "Keep the prompt under 60,000 characters.").optional(),
  tags: z.array(z.string()).max(20, "Use 20 tags or fewer.").optional(),
  target_tool: z.string().trim().max(60, "Keep the tool name under 60 characters.").optional(),
});

const updateSchema = z.object({
  title: z.string().trim().min(1, "Give the prompt a title.").max(140, "Keep the title under 140 characters.").optional(),
  body: z.string().max(60000, "Keep the prompt under 60,000 characters.").optional(),
  tags: z.array(z.string()).max(20, "Use 20 tags or fewer.").optional(),
  target_tool: z.string().trim().max(60, "Keep the tool name under 60 characters.").optional(),
});

const versionSchema = z.object({
  title: z.string().trim().min(1, "Give the prompt a title.").max(140, "Keep the title under 140 characters.").optional(),
  body: z.string().max(60000, "Keep the prompt under 60,000 characters.").optional(),
  tags: z.array(z.string()).max(20, "Use 20 tags or fewer.").optional(),
  target_tool: z.string().trim().max(60, "Keep the tool name under 60 characters.").optional(),
});

async function getPrompt(db: D1Database, id: string) {
  const row = await one<PromptRow>(db, "SELECT * FROM prompts WHERE id = ?", id);
  return row ? mapPrompt(row) : null;
}

prompts.post("/projects/:projectId/prompts", async (c) => {
  const db = c.env.DB;
  const projectId = c.req.param("projectId");
  const project = await getProject(db, projectId);
  if (!project) throw notFound("Project");

  const body = await parseJson(c.req.raw, createSchema);
  const id = newId();
  const timestamp = nowIso();
  await run(
    db,
    `INSERT INTO prompts (id, project_id, title, body, tags, target_tool, version, parent_prompt_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`,
    id,
    projectId,
    body.title,
    body.body ?? "",
    JSON.stringify(cleanTagList(body.tags)),
    body.target_tool ?? "",
    timestamp,
    timestamp,
  );
  await touchProject(db, projectId, timestamp);
  return c.json({ prompt: await getPrompt(db, id) }, 201);
});

prompts.patch("/prompts/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const existing = await getPrompt(db, id);
  if (!existing) throw notFound("Prompt");

  const child = await one<{ id: string }>(db, "SELECT id FROM prompts WHERE parent_prompt_id = ? LIMIT 1", id);
  if (child) {
    throw new ApiError(409, "This version is history. Save a new version to make changes.");
  }

  const body = await parseJson(c.req.raw, updateSchema);
  const sets: string[] = [];
  const values: unknown[] = [];
  if (body.title !== undefined) {
    sets.push("title = ?");
    values.push(body.title);
  }
  if (body.body !== undefined) {
    sets.push("body = ?");
    values.push(body.body);
  }
  if (body.tags !== undefined) {
    sets.push("tags = ?");
    values.push(JSON.stringify(cleanTagList(body.tags)));
  }
  if (body.target_tool !== undefined) {
    sets.push("target_tool = ?");
    values.push(body.target_tool);
  }

  const timestamp = nowIso();
  if (sets.length > 0) {
    sets.push("updated_at = ?");
    values.push(timestamp);
    await run(db, `UPDATE prompts SET ${sets.join(", ")} WHERE id = ?`, ...values, id);
    await touchProject(db, existing.project_id, timestamp);
  }
  return c.json({ prompt: await getPrompt(db, id) });
});

prompts.post("/prompts/:id/versions", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const source = await getPrompt(db, id);
  if (!source) throw notFound("Prompt");

  const body = await parseJson(c.req.raw, versionSchema);
  const familyRootId = source.parent_prompt_id ?? source.id;
  const maxRow = await one<{ max: number | null }>(
    db,
    "SELECT MAX(version) AS max FROM prompts WHERE id = ? OR parent_prompt_id = ?",
    familyRootId,
    familyRootId,
  );
  const nextVersion = Number(maxRow?.max ?? source.version) + 1;
  const newPromptId = newId();
  const timestamp = nowIso();

  await run(
    db,
    `INSERT INTO prompts (id, project_id, title, body, tags, target_tool, version, parent_prompt_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newPromptId,
    source.project_id,
    body.title ?? source.title,
    body.body ?? source.body,
    JSON.stringify(body.tags !== undefined ? cleanTagList(body.tags) : source.tags),
    body.target_tool ?? source.target_tool,
    nextVersion,
    familyRootId,
    timestamp,
    timestamp,
  );
  await touchProject(db, source.project_id, timestamp);
  return c.json({ prompt: await getPrompt(db, newPromptId) }, 201);
});

prompts.delete("/prompts/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const existing = await getPrompt(db, id);
  if (!existing) throw notFound("Prompt");

  const rootId = existing.parent_prompt_id ?? id;
  await db.batch([
    db.prepare("DELETE FROM prompts WHERE parent_prompt_id = ?").bind(rootId),
    db.prepare("DELETE FROM prompts WHERE id = ?").bind(rootId),
  ]);
  await touchProject(db, existing.project_id, nowIso());
  return c.json({ ok: true });
});

/** List all prompts for a project (used by the export builder). */
export async function listPromptRows(db: D1Database, projectId: string): Promise<Prompt[]> {
  const rows = await all<PromptRow>(db, "SELECT * FROM prompts WHERE project_id = ? ORDER BY updated_at DESC", projectId);
  return rows.map(mapPrompt);
}

export default prompts;
