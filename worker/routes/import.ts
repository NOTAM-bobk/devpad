import { Hono } from "hono";
import { importCounts, MAX_BACKUP_BYTES, prepareImport, type NormalizedImport } from "../../shared/import";
import type { ChecklistItemNode } from "../../shared/types";
import { one } from "../lib/db";
import { ApiError } from "../lib/http";
import { uniqueSlug } from "../lib/slug";
import { getProjectSummary } from "../lib/workspace";

const importer = new Hono<{ Bindings: Env }>();

function flattenChecklistItems(nodes: ChecklistItemNode[]): Array<ChecklistItemNode & { depth: number }> {
  const out: Array<ChecklistItemNode & { depth: number }> = [];
  const walk = (list: ChecklistItemNode[], depth: number): void => {
    for (const node of list) {
      out.push({ ...node, depth });
      if (depth === 0 && node.children.length > 0) walk(node.children, 1);
    }
  };
  walk(nodes, 0);
  return out;
}

/** Insert a normalized backup as a new project. Uses the ids in the payload when present. */
async function insertImportedWorkspace(db: D1Database, data: NormalizedImport): Promise<void> {
  const statements: D1PreparedStatement[] = [];
  const p = data.project;
  const existing = await one<{ id: string }>(db, "SELECT id FROM projects WHERE id = ?", p.id);
  if (existing) throw new ApiError(409, "That project already exists.");
  p.slug = await uniqueSlug(db, p.slug || p.name);

  statements.push(
    db
      .prepare(
        `INSERT INTO projects (id, name, slug, summary, status, tech_stack, tags, color, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        p.id,
        p.name,
        p.slug,
        p.summary,
        p.status,
        JSON.stringify(p.tech_stack),
        JSON.stringify(p.tags),
        p.color,
        p.created_at,
        p.updated_at,
      ),
  );

  for (const column of data.columns) {
    statements.push(
      db
        .prepare("INSERT INTO board_columns (id, project_id, name, position, is_done, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(column.id, p.id, column.name, column.position, column.is_done ? 1 : 0, column.created_at),
    );
  }

  for (const milestone of data.milestones) {
    statements.push(
      db
        .prepare(
          `INSERT INTO milestones (id, project_id, title, description, start_date, target_date, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          milestone.id,
          p.id,
          milestone.title,
          milestone.description,
          milestone.start_date,
          milestone.target_date,
          milestone.sort_order,
          milestone.created_at,
          milestone.updated_at,
        ),
    );
  }

  for (const card of data.cards) {
    statements.push(
      db
        .prepare(
          `INSERT INTO kanban_cards (id, project_id, column_id, milestone_id, title, description_md, position, tags, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          card.id,
          p.id,
          card.column_id,
          card.milestone_id,
          card.title,
          card.description_md,
          card.position,
          JSON.stringify(card.tags),
          card.created_at,
          card.updated_at,
        ),
    );
  }

  for (const idea of data.ideas) {
    statements.push(
      db
        .prepare(
          `INSERT INTO ideas (id, project_id, title, description_md, priority, effort, status, promoted_card_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          idea.id,
          p.id,
          idea.title,
          idea.description_md,
          idea.priority,
          idea.effort,
          idea.status,
          idea.promoted_card_id,
          idea.created_at,
          idea.updated_at,
        ),
    );
  }

  // Insert prompt roots before versions so the parent foreign key is satisfied.
  const promptOrder = [
    ...data.prompts.filter((prompt) => prompt.parent_prompt_id === null),
    ...data.prompts.filter((prompt) => prompt.parent_prompt_id !== null),
  ];
  for (const prompt of promptOrder) {
    statements.push(
      db
        .prepare(
          `INSERT INTO prompts (id, project_id, title, body, tags, target_tool, version, parent_prompt_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          prompt.id,
          p.id,
          prompt.title,
          prompt.body,
          JSON.stringify(prompt.tags),
          prompt.target_tool,
          prompt.version,
          prompt.parent_prompt_id,
          prompt.created_at,
          prompt.updated_at,
        ),
    );
  }

  for (const checklist of data.checklists) {
    statements.push(
      db
        .prepare("INSERT INTO checklists (id, project_id, title, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(checklist.id, p.id, checklist.title, checklist.position, checklist.created_at, checklist.updated_at),
    );
    // Roots first, then sub-tasks, so parent_id always points at an existing row.
    const items = flattenChecklistItems(checklist.items);
    for (const depth of [0, 1]) {
      for (const item of items.filter((entry) => entry.depth === depth)) {
        statements.push(
          db
            .prepare(
              `INSERT INTO checklist_items (id, checklist_id, parent_id, label, is_done, sort_order, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              item.id,
              checklist.id,
              item.parent_id,
              item.label,
              item.is_done ? 1 : 0,
              item.sort_order,
              item.created_at,
              item.updated_at,
            ),
        );
      }
    }
  }

  for (const item of data.inbox) {
    statements.push(
      db
        .prepare("INSERT INTO inbox_items (id, project_id, content, item_type_hint, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(item.id, p.id, item.content, item.item_type_hint, item.created_at),
    );
  }

  for (const resource of data.resources) {
    statements.push(
      db
        .prepare(
          `INSERT INTO resources (id, project_id, kind, title, url_or_path, mime_type, size_bytes, created_at)
           VALUES (?, ?, 'link', ?, ?, '', 0, ?)`,
        )
        .bind(resource.id, p.id, resource.title, resource.url_or_path, resource.created_at),
    );
  }

  for (let start = 0; start < statements.length; start += 40) {
    await db.batch(statements.slice(start, start + 40));
  }
}

importer.post("/import", async (c) => {
  const contentType = c.req.header("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new ApiError(415, "Send JSON with the Content-Type application/json header.");
  }
  const rawText = await c.req.text();
  if (rawText.length > MAX_BACKUP_BYTES) {
    throw new ApiError(413, "That backup is larger than 5 MB.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new ApiError(400, "That file is not valid JSON.");
  }
  const prepared = prepareImport(parsed);
  if (!prepared.ok) throw new ApiError(400, prepared.error);

  const db = c.env.DB;
  await insertImportedWorkspace(db, prepared.data);
  const project = await getProjectSummary(db, prepared.data.project.id);
  return c.json(
    {
      project,
      imported: importCounts(prepared.data),
      skipped_files: prepared.data.skipped_files,
    },
    201,
  );
});

export default importer;
