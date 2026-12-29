import { Hono } from "hono";
import {
  HINT_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
  type InboxHint,
  type Priority,
  type ProjectStatus,
  type SearchResponse,
  type SearchResult,
} from "../../shared/types";
import { all } from "../lib/db";
import { parseList, firstLineTitle } from "../lib/util";

const search = new Hono<{ Bindings: Env }>();

interface BaseRow {
  id: string;
  project_id?: string;
  project_name?: string;
  project_color?: string;
  title?: string;
  body?: string;
  tags?: string;
  updated_at?: string;
}

function makeSnippet(text: string, query: string, radius = 64): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return "";
  const index = flat.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0) return flat.length > radius * 2 ? `${flat.slice(0, radius * 2).trimEnd()}…` : flat;
  const start = Math.max(0, index - radius);
  const end = Math.min(flat.length, index + query.length + radius);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end).trim()}${end < flat.length ? "…" : ""}`;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

search.get("/search", async (c) => {
  const db = c.env.DB;
  const rawQuery = (c.req.query("q") ?? "").trim().slice(0, 200);
  const projectId = c.req.query("project_id")?.trim() || undefined;
  const explicitTag = c.req.query("tag")?.trim().toLowerCase() || undefined;
  // Typing "#tag" in the search box is a shortcut for the tag filter.
  const hashTag = /^#([^\s#]+)$/.exec(rawQuery)?.[1]?.toLowerCase();
  const tagFilter = explicitTag ?? hashTag;
  const query = hashTag && !explicitTag ? hashTag : rawQuery;
  const perType = Math.min(Math.max(Number(c.req.query("limit") ?? 8) || 8, 1), 20);

  if (!query) {
    const empty: SearchResponse = { query: "", results: [], tags: [] };
    return c.json(empty);
  }

  const pattern = `%${escapeLike(query)}%`;
  const projectClause = (alias: string): { sql: string; params: unknown[] } =>
    projectId ? { sql: ` AND ${alias}.project_id = ?`, params: [projectId] } : { sql: "", params: [] };

  const projectWhere = projectId ? " AND p.id = ?" : "";
  const projectParams = projectId ? [projectId] : [];

  const promptClause = projectClause("p");
  const ideaClause = projectClause("i");
  const cardClause = projectClause("c");
  const checklistClause = projectClause("ck");
  const inboxClause = projectClause("ii");

  const [
    projectRows,
    promptRows,
    ideaRows,
    cardRows,
    checklistRows,
    inboxRows,
  ] = await Promise.all([
    all<BaseRow>(
      db,
      `SELECT p.id, p.name AS title, p.summary AS body, p.tags, p.color AS project_color, p.status, p.updated_at
       FROM projects p
       WHERE (p.name LIKE ? ESCAPE '\\' OR p.summary LIKE ? ESCAPE '\\' OR p.tags LIKE ? ESCAPE '\\')${projectWhere}
       ORDER BY p.updated_at DESC LIMIT ?`,
      pattern,
      pattern,
      pattern,
      ...projectParams,
      perType,
    ),
    all<BaseRow & { version: number; parent_prompt_id: string | null; target_tool: string; project_id: string; project_name: string }>(
      db,
      `SELECT p.id, p.project_id, pr.name AS project_name, pr.color AS project_color, p.title, p.body, p.tags,
              p.version, p.parent_prompt_id, p.target_tool, p.updated_at
       FROM prompts p JOIN projects pr ON pr.id = p.project_id
       WHERE (p.title LIKE ? ESCAPE '\\' OR p.body LIKE ? ESCAPE '\\' OR p.tags LIKE ? ESCAPE '\\')${promptClause.sql}
       ORDER BY p.updated_at DESC LIMIT ?`,
      pattern,
      pattern,
      pattern,
      ...promptClause.params,
      perType * 3,
    ),
    all<BaseRow & { priority: string; effort: string; project_id: string; project_name: string }>(
      db,
      `SELECT i.id, i.project_id, pr.name AS project_name, pr.color AS project_color, i.title, i.description_md AS body,
              i.priority, i.effort, i.updated_at
       FROM ideas i JOIN projects pr ON pr.id = i.project_id
       WHERE (i.title LIKE ? ESCAPE '\\' OR i.description_md LIKE ? ESCAPE '\\')${ideaClause.sql}
       ORDER BY i.updated_at DESC LIMIT ?`,
      pattern,
      pattern,
      ...ideaClause.params,
      perType,
    ),
    all<BaseRow & { column_name: string; project_id: string; project_name: string }>(
      db,
      `SELECT c.id, c.project_id, pr.name AS project_name, pr.color AS project_color, c.title, c.description_md AS body,
              c.tags, col.name AS column_name, c.updated_at
       FROM kanban_cards c
       JOIN projects pr ON pr.id = c.project_id
       JOIN board_columns col ON col.id = c.column_id
       WHERE (c.title LIKE ? ESCAPE '\\' OR c.description_md LIKE ? ESCAPE '\\' OR c.tags LIKE ? ESCAPE '\\')${cardClause.sql}
       ORDER BY c.updated_at DESC LIMIT ?`,
      pattern,
      pattern,
      pattern,
      ...cardClause.params,
      perType,
    ),
    all<BaseRow & { checklist_title: string; project_id: string; project_name: string }>(
      db,
      `SELECT ci.id, ck.project_id AS project_id, pr.name AS project_name, pr.color AS project_color,
              ci.label AS title, ck.title AS checklist_title, ci.updated_at
       FROM checklist_items ci
       JOIN checklists ck ON ck.id = ci.checklist_id
       JOIN projects pr ON pr.id = ck.project_id
       WHERE (ci.label LIKE ? ESCAPE '\\')${checklistClause.sql}
       ORDER BY ci.updated_at DESC LIMIT ?`,
      pattern,
      ...checklistClause.params,
      perType,
    ),
    all<BaseRow & { item_type_hint: string; content: string; project_id: string | null; project_name: string | null }>(
      db,
      `SELECT ii.id, ii.project_id, pr.name AS project_name, pr.color AS project_color, ii.content,
              ii.item_type_hint, ii.created_at AS updated_at
       FROM inbox_items ii LEFT JOIN projects pr ON pr.id = ii.project_id
       WHERE (ii.content LIKE ? ESCAPE '\\')${inboxClause.sql}
       ORDER BY ii.created_at DESC LIMIT ?`,
      pattern,
      ...inboxClause.params,
      perType,
    ),
  ]);

  const results: SearchResult[] = [];

  for (const row of projectRows) {
    results.push({
      type: "project",
      id: row.id,
      project_id: row.id,
      project_name: row.title ?? "Untitled project",
      project_color: row.project_color ?? "marigold",
      title: row.title ?? "Untitled project",
      snippet: makeSnippet(row.body ?? "", query),
      tab: "inbox",
      tags: parseList(row.tags),
      meta: STATUS_LABELS[(row as BaseRow & { status?: string }).status as ProjectStatus] ?? "",
      updated_at: row.updated_at ?? "",
    });
  }

  const seenPromptFamilies = new Set<string>();
  for (const row of promptRows) {
    const family = row.parent_prompt_id ?? row.id;
    if (seenPromptFamilies.has(family)) continue;
    seenPromptFamilies.add(family);
    results.push({
      type: "prompt",
      id: row.id,
      project_id: row.project_id,
      project_name: row.project_name,
      project_color: row.project_color ?? "marigold",
      title: row.title ?? "Untitled prompt",
      snippet: makeSnippet(row.body ?? "", query),
      tab: "prompts",
      tags: parseList(row.tags),
      meta: `v${Number(row.version)}${row.target_tool ? ` · ${row.target_tool}` : ""}`,
      updated_at: row.updated_at ?? "",
    });
  }

  for (const row of ideaRows) {
    results.push({
      type: "idea",
      id: row.id,
      project_id: row.project_id,
      project_name: row.project_name,
      project_color: row.project_color ?? "marigold",
      title: row.title ?? "Untitled idea",
      snippet: makeSnippet(row.body ?? "", query),
      tab: "ideas",
      tags: [],
      meta: PRIORITY_LABELS[row.priority as Priority] ?? "",
      updated_at: row.updated_at ?? "",
    });
  }

  for (const row of cardRows) {
    results.push({
      type: "card",
      id: row.id,
      project_id: row.project_id,
      project_name: row.project_name,
      project_color: row.project_color ?? "marigold",
      title: row.title ?? "Untitled card",
      snippet: makeSnippet(row.body ?? "", query),
      tab: "roadmap",
      tags: parseList(row.tags),
      meta: row.column_name,
      updated_at: row.updated_at ?? "",
    });
  }

  for (const row of checklistRows) {
    results.push({
      type: "checklist",
      id: row.id,
      project_id: row.project_id,
      project_name: row.project_name,
      project_color: row.project_color ?? "marigold",
      title: row.title ?? "Task",
      snippet: `In checklist: ${row.checklist_title}`,
      tab: "checklists",
      tags: [],
      meta: row.checklist_title,
      updated_at: row.updated_at ?? "",
    });
  }

  for (const row of inboxRows) {
    results.push({
      type: "inbox",
      id: row.id,
      project_id: row.project_id ?? "",
      project_name: row.project_name ?? "Global inbox",
      project_color: row.project_color ?? "marigold",
      title: firstLineTitle(row.content, 80),
      snippet: makeSnippet(row.content, query),
      tab: "inbox",
      tags: [],
      meta: HINT_LABELS[row.item_type_hint as InboxHint] ?? "Note",
      updated_at: row.updated_at ?? "",
    });
  }

  const allTags: string[] = [];
  const seenTags = new Set<string>();
  for (const result of results) {
    for (const tag of result.tags) {
      const key = tag.toLowerCase();
      if (seenTags.has(key)) continue;
      seenTags.add(key);
      allTags.push(tag);
    }
  }

  let filtered = results;
  if (tagFilter) {
    filtered = results.filter((result) => result.tags.some((tag) => tag.toLowerCase() === tagFilter));
    if (!seenTags.has(tagFilter) && allTags.length < 30) {
      const original = results.flatMap((r) => r.tags).find((t) => t.toLowerCase() === tagFilter);
      if (original) allTags.push(original);
    }
  }

  const typeOrder: Record<string, number> = { project: 0, prompt: 1, idea: 2, card: 3, checklist: 4, inbox: 5 };
  filtered.sort(
    (a, b) => typeOrder[a.type] - typeOrder[b.type] || b.updated_at.localeCompare(a.updated_at),
  );

  const response: SearchResponse = {
    query,
    results: filtered.slice(0, 80),
    tags: allTags.slice(0, 30),
  };
  return c.json(response);
});

export default search;
