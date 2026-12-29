import { Hono } from "hono";
import { z } from "zod";
import { COLOR_KEYS, DEFAULT_COLUMNS, PROJECT_STATUSES } from "../../shared/types";
import { all, run } from "../lib/db";
import { notFound, parseJson } from "../lib/http";
import { createSampleProject } from "../lib/sample";
import { uniqueSlug } from "../lib/slug";
import { cleanTagList, newId, nowIso } from "../lib/util";
import { getProject, getProjectSummary, getWorkspace, listProjectSummaries } from "../lib/workspace";

const projects = new Hono<{ Bindings: Env }>();

const createSchema = z.object({
  name: z.string().trim().min(1, "Give the project a name.").max(120, "Keep the name under 120 characters."),
  summary: z.string().trim().max(2000, "Keep the summary under 2000 characters.").optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  tags: z.array(z.string()).max(30, "Use 30 tags or fewer.").optional(),
  tech_stack: z.array(z.string()).max(30, "Use 30 stack items or fewer.").optional(),
  color: z.enum(COLOR_KEYS).optional(),
});

const updateSchema = z.object({
  name: z.string().trim().min(1, "Give the project a name.").max(120, "Keep the name under 120 characters.").optional(),
  summary: z.string().trim().max(2000, "Keep the summary under 2000 characters.").optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  tags: z.array(z.string()).max(30, "Use 30 tags or fewer.").optional(),
  tech_stack: z.array(z.string()).max(30, "Use 30 stack items or fewer.").optional(),
  color: z.enum(COLOR_KEYS).optional(),
});

projects.get("/projects", async (c) => {
  const list = await listProjectSummaries(c.env.DB);
  return c.json({ projects: list });
});

projects.post("/projects", async (c) => {
  const body = await parseJson(c.req.raw, createSchema);
  const db = c.env.DB;
  const id = newId();
  const timestamp = nowIso();
  const slug = await uniqueSlug(db, body.name);

  const statements = [
    db
      .prepare(
        `INSERT INTO projects (id, name, slug, summary, status, tech_stack, tags, color, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        body.name,
        slug,
        body.summary ?? "",
        body.status ?? "building",
        JSON.stringify(cleanTagList(body.tech_stack)),
        JSON.stringify(cleanTagList(body.tags)),
        body.color ?? "marigold",
        timestamp,
        timestamp,
      ),
    ...DEFAULT_COLUMNS.map((column, index) =>
      db
        .prepare("INSERT INTO board_columns (id, project_id, name, position, is_done, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(newId(), id, column.name, index + 1, column.is_done ? 1 : 0, timestamp),
    ),
  ];
  await db.batch(statements);

  const project = await getProjectSummary(db, id);
  return c.json({ project }, 201);
});

projects.post("/sample-project", async (c) => {
  const id = await createSampleProject(c.env.DB, c.env.FILES);
  const project = await getProjectSummary(c.env.DB, id);
  return c.json({ project }, 201);
});

projects.get("/projects/:id", async (c) => {
  const workspace = await getWorkspace(c.env.DB, c.req.param("id"));
  if (!workspace) throw notFound("Project");
  return c.json(workspace);
});

projects.patch("/projects/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const existing = await getProject(db, id);
  if (!existing) throw notFound("Project");

  const body = await parseJson(c.req.raw, updateSchema);
  const sets: string[] = [];
  const values: unknown[] = [];

  if (body.name !== undefined) {
    sets.push("name = ?");
    values.push(body.name);
  }
  if (body.summary !== undefined) {
    sets.push("summary = ?");
    values.push(body.summary);
  }
  if (body.status !== undefined) {
    sets.push("status = ?");
    values.push(body.status);
  }
  if (body.tech_stack !== undefined) {
    sets.push("tech_stack = ?");
    values.push(JSON.stringify(cleanTagList(body.tech_stack)));
  }
  if (body.tags !== undefined) {
    sets.push("tags = ?");
    values.push(JSON.stringify(cleanTagList(body.tags)));
  }
  if (body.color !== undefined) {
    sets.push("color = ?");
    values.push(body.color);
  }

  if (sets.length > 0) {
    sets.push("updated_at = ?");
    values.push(nowIso());
    await run(db, `UPDATE projects SET ${sets.join(", ")} WHERE id = ?`, ...values, id);
  }

  const project = await getProjectSummary(db, id);
  return c.json({ project });
});

projects.delete("/projects/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const existing = await getProject(db, id);
  if (!existing) throw notFound("Project");

  const fileRows = await all<{ url_or_path: string }>(
    db,
    "SELECT url_or_path FROM resources WHERE project_id = ? AND kind = 'file'",
    id,
  );
  if (fileRows.length > 0 && c.env.FILES) {
    try {
      await c.env.FILES.delete(fileRows.map((row) => row.url_or_path));
    } catch (error) {
      console.error(JSON.stringify({ message: "R2 cleanup failed while deleting project", projectId: id, error: String(error) }));
    }
  }

  // Delete children explicitly so cleanup does not depend on foreign key enforcement.
  await db.batch([
    db.prepare("DELETE FROM checklist_items WHERE checklist_id IN (SELECT id FROM checklists WHERE project_id = ?)").bind(id),
    db.prepare("DELETE FROM checklists WHERE project_id = ?").bind(id),
    db.prepare("DELETE FROM kanban_cards WHERE project_id = ?").bind(id),
    db.prepare("DELETE FROM board_columns WHERE project_id = ?").bind(id),
    db.prepare("DELETE FROM ideas WHERE project_id = ?").bind(id),
    db.prepare("DELETE FROM milestones WHERE project_id = ?").bind(id),
    db.prepare("DELETE FROM prompts WHERE project_id = ?").bind(id),
    db.prepare("DELETE FROM inbox_items WHERE project_id = ?").bind(id),
    db.prepare("DELETE FROM resources WHERE project_id = ?").bind(id),
    db.prepare("DELETE FROM projects WHERE id = ?").bind(id),
  ]);

  return c.json({ ok: true });
});

export default projects;
