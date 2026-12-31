// In-browser implementation of the DevPad API for offline work and local-first
// writes. Each handler updates the local store and returns the equivalent
// network request(s) to replay to the Worker when a connection is available.

import {
  COLOR_KEYS,
  DEFAULT_COLUMNS,
  EFFORTS,
  INBOX_HINTS,
  MAX_UPLOAD_BYTES,
  PRIORITIES,
  PRIORITY_LABELS,
  PROJECT_STATUSES,
  STATUS_LABELS,
  HINT_LABELS,
  type BoardColumn,
  type ChecklistItemNode,
  type ChecklistWithItems,
  type Effort,
  type Idea,
  type IdeaStatus,
  type InboxHint,
  type InboxItem,
  type KanbanCard,
  type Milestone,
  type Priority,
  type ProjectCounts,
  type ProjectStatus,
  type ProjectSummary,
  type Prompt,
  type Resource,
  type SearchResponse,
  type SearchResult,
  type SearchResultType,
  type Workspace,
} from "../../../shared/types";
import { importCounts, MAX_BACKUP_BYTES, prepareImport, toImportEnvelope } from "../../../shared/import";
import { buildSampleProject } from "../../../shared/sample";
import { cacheResourceBlob, cleanLocalFileName, removeCachedResource, resolveLocalFileType } from "./files";
import {
  bumpEpoch,
  deleteWorkspaceRecord,
  exclusive,
  persistInbox,
  persistOutbox,
  persistProjects,
  persistTombstones,
  persistWorkspace,
  refreshStatusFromState,
  state,
  type OutboxEntry,
  type OutboxMethod,
  type UploadPayload,
} from "./store";

export class LocalApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "LocalApiError";
    this.status = status;
  }
}

export interface SyncRequest {
  method: OutboxMethod;
  path: string;
  body?: unknown;
  upload?: UploadPayload;
}

export interface LocalResult {
  status: number;
  data: unknown;
  sync: SyncRequest[];
}

type Dict = Record<string, unknown>;
type LocalState = ReturnType<typeof state>;

const isDict = (value: unknown): value is Dict =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const clone = <T>(value: T): T => structuredClone(value);

function fail(status: number, message: string): never {
  throw new LocalApiError(status, message);
}

const nowIso = (): string => new Date().toISOString();
const newUuid = (): string => crypto.randomUUID();
const asString = (value: unknown, fallback = ""): string => (typeof value === "string" ? value : fallback);
const trim = (value: unknown): string => asString(value).trim();
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

function cleanList(values: unknown, max = 24): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    if (typeof raw !== "string") continue;
    const value = raw.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length >= max) break;
  }
  return out;
}

function slugify(value: string): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "project";
}

function uniqueSlug(list: ProjectSummary[], name: string, excludeId?: string): string {
  const base = slugify(name);
  let candidate = base;
  for (let suffix = 2; suffix < 500; suffix += 1) {
    if (!list.some((project) => project.slug === candidate && project.id !== excludeId)) return candidate;
    candidate = `${base}-${suffix}`;
  }
  return `${base}-${newUuid().slice(0, 8)}`;
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1).trimEnd()}…`;
}

function firstLineTitle(content: string, max = 90): string {
  const first = content.trim().split(/\r?\n/).find((line) => line.trim().length > 0) ?? "Untitled";
  const cleaned =
    first
      .replace(/^#{1,6}\s+/, "")
      .replace(/^[-*+]\s+/, "")
      .replace(/^>\s+/, "")
      .trim() || "Untitled";
  return truncate(cleaned, max);
}

function detectHint(content: string): InboxHint {
  const trimmed = content.trim();
  try {
    const url = new URL(trimmed);
    if (url.protocol === "http:" || url.protocol === "https:") return "link";
  } catch {
    // not a bare URL
  }
  if (trimmed.includes("```") || /^(system\s+)?prompt\b/i.test(trimmed)) return "prompt";
  if (/^(idea|feature)\b/i.test(trimmed)) return "idea";
  if (/^[-*]\s*\[[ xX]\]/i.test(trimmed)) return "task";
  return "note";
}

function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (raw.length === 0 || raw.length > 2000) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

function emptyToNull(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function zeroCounts(): ProjectCounts {
  return {
    prompts: 0,
    ideas: 0,
    cards: 0,
    cards_done: 0,
    checklist_items: 0,
    checklist_done: 0,
    inbox: 0,
    resources: 0,
    milestones: 0,
    checklists: 0,
  };
}

function countTree(nodes: ChecklistItemNode[]): { total: number; done: number } {
  return nodes.reduce(
    (acc, node) => {
      const child = countTree(node.children);
      return { total: acc.total + 1 + child.total, done: acc.done + (node.is_done ? 1 : 0) + child.done };
    },
    { total: 0, done: 0 },
  );
}

function recalcWorkspace(ws: Workspace): Workspace {
  const doneColumns = new Set(ws.columns.filter((column) => column.is_done).map((column) => column.id));
  const cardsDone = ws.cards.filter((card) => doneColumns.has(card.column_id)).length;
  let totalTasks = 0;
  let doneTasks = 0;
  for (const checklist of ws.checklists) {
    const stats = countTree(checklist.items);
    totalTasks += stats.total;
    doneTasks += stats.done;
  }
  const counts: ProjectCounts = {
    prompts: ws.prompts.filter((prompt) => prompt.parent_prompt_id === null).length,
    ideas: ws.ideas.length,
    cards: ws.cards.length,
    cards_done: cardsDone,
    checklist_items: totalTasks,
    checklist_done: doneTasks,
    inbox: ws.inbox.length,
    resources: ws.resources.length,
    milestones: ws.milestones.length,
    checklists: ws.checklists.length,
  };
  const total = counts.cards + counts.checklist_items;
  const done = counts.cards_done + counts.checklist_done;
  return {
    ...ws,
    project: { ...ws.project, counts, progress: total === 0 ? 0 : Math.round((done / total) * 100) },
  };
}

function requireWorkspace(st: LocalState, id: string): Workspace {
  const ws = st.workspaces.get(id);
  if (!ws) fail(404, "Project not found. It may have been deleted.");
  return ws;
}

function findWorkspaceBy(st: LocalState, predicate: (ws: Workspace) => boolean): Workspace | null {
  for (const ws of st.workspaces.values()) if (predicate(ws)) return ws;
  return null;
}

/** Recalculate, store, persist, and update the dashboard summary for a workspace. */
async function commitWorkspace(st: LocalState, ws: Workspace, timestamp: string): Promise<Workspace> {
  ws.project.updated_at = timestamp;
  const next = recalcWorkspace(ws);
  st.workspaces.set(next.project.id, next);
  const index = st.projects.findIndex((project) => project.id === next.project.id);
  if (index >= 0) st.projects[index] = next.project;
  else st.projects.push(next.project);
  await Promise.all([persistWorkspace(next.project.id), persistProjects()]);
  return next;
}

/* ------------------------------ Checklist helpers --------------------------- */

function removeTree(nodes: ChecklistItemNode[], id: string): ChecklistItemNode[] {
  return nodes
    .filter((node) => node.id !== id)
    .map((node) => (node.children.length > 0 ? { ...node, children: removeTree(node.children, id) } : node));
}

function appendTree(nodes: ChecklistItemNode[], parentId: string | null, child: ChecklistItemNode): ChecklistItemNode[] {
  if (!parentId) return [...nodes, child];
  return nodes.map((node) => {
    if (node.id === parentId) return { ...node, children: [...node.children, child] };
    if (node.children.length === 0) return node;
    return { ...node, children: appendTree(node.children, parentId, child) };
  });
}

function locateTreeItem(
  nodes: ChecklistItemNode[],
  id: string,
): { item: ChecklistItemNode; siblings: ChecklistItemNode[]; nodes: ChecklistItemNode[] } | null {
  const index = nodes.findIndex((node) => node.id === id);
  if (index >= 0) return { item: nodes[index], siblings: nodes, nodes };
  for (const node of nodes) {
    if (node.children.length === 0) continue;
    const found = locateTreeItem(node.children, id);
    if (found) return found;
  }
  return null;
}

/* ------------------------------ Local search -------------------------------- */

function makeSnippet(text: string, query: string, radius = 64): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return "";
  const index = flat.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0) return flat.length > radius * 2 ? `${flat.slice(0, radius * 2).trimEnd()}…` : flat;
  const start = Math.max(0, index - radius);
  const end = Math.min(flat.length, index + query.length + radius);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end).trim()}${end < flat.length ? "…" : ""}`;
}

function searchLocally(st: LocalState, url: URL): SearchResponse {
  const rawQuery = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
  const projectId = url.searchParams.get("project_id")?.trim() || undefined;
  const explicitTag = url.searchParams.get("tag")?.trim().toLowerCase() || undefined;
  const hashTag = /^#([^\s#]+)$/.exec(rawQuery)?.[1]?.toLowerCase();
  const tagFilter = explicitTag ?? hashTag;
  const query = hashTag && !explicitTag ? hashTag : rawQuery;
  const perType = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 8) || 8, 1), 20);
  if (!query) return { query: "", results: [], tags: [] };

  const needle = query.toLowerCase();
  const matches = (...values: string[]): boolean => values.some((value) => value.toLowerCase().includes(needle));
  const groups: Record<SearchResultType, SearchResult[]> = {
    project: [],
    prompt: [],
    idea: [],
    card: [],
    checklist: [],
    inbox: [],
  };
  const add = (type: SearchResultType, result: SearchResult, limit: number): void => {
    if (groups[type].length >= limit) return;
    groups[type].push(result);
  };

  const projects = st.projects.filter((project) => !projectId || project.id === projectId);
  for (const project of projects) {
    if (!matches(project.name, project.summary, project.tags.join(" "))) continue;
    add(
      "project",
      {
        type: "project",
        id: project.id,
        project_id: project.id,
        project_name: project.name,
        project_color: project.color,
        title: project.name,
        snippet: makeSnippet(project.summary, query),
        tab: "inbox",
        tags: project.tags,
        meta: STATUS_LABELS[project.status] ?? "",
        updated_at: project.updated_at,
      },
      perType,
    );
  }

  const workspaces = [...st.workspaces.values()].filter((ws) => !projectId || ws.project.id === projectId);
  for (const ws of workspaces) {
    const project = ws.project;
    const baseMeta = { project_id: project.id, project_name: project.name, project_color: project.color };

    const prompts = [...ws.prompts].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    const seenFamilies = new Set<string>();
    for (const prompt of prompts) {
      const family = prompt.parent_prompt_id ?? prompt.id;
      if (seenFamilies.has(family)) continue;
      if (!matches(prompt.title, prompt.body, prompt.tags.join(" "))) continue;
      seenFamilies.add(family);
      add(
        "prompt",
        {
          ...baseMeta,
          type: "prompt",
          id: prompt.id,
          title: prompt.title,
          snippet: makeSnippet(prompt.body, query),
          tab: "prompts",
          tags: prompt.tags,
          meta: `v${prompt.version}${prompt.target_tool ? ` · ${prompt.target_tool}` : ""}`,
          updated_at: prompt.updated_at,
        },
        perType,
      );
    }

    for (const idea of [...ws.ideas].sort((a, b) => b.updated_at.localeCompare(a.updated_at))) {
      if (!matches(idea.title, idea.description_md)) continue;
      add(
        "idea",
        {
          ...baseMeta,
          type: "idea",
          id: idea.id,
          title: idea.title,
          snippet: makeSnippet(idea.description_md, query),
          tab: "ideas",
          tags: [],
          meta: PRIORITY_LABELS[idea.priority] ?? "",
          updated_at: idea.updated_at,
        },
        perType,
      );
    }

    const columnNames = new Map(ws.columns.map((column) => [column.id, column.name]));
    for (const card of [...ws.cards].sort((a, b) => b.updated_at.localeCompare(a.updated_at))) {
      if (!matches(card.title, card.description_md, card.tags.join(" "))) continue;
      add(
        "card",
        {
          ...baseMeta,
          type: "card",
          id: card.id,
          title: card.title,
          snippet: makeSnippet(card.description_md, query),
          tab: "roadmap",
          tags: card.tags,
          meta: columnNames.get(card.column_id) ?? "",
          updated_at: card.updated_at,
        },
        perType,
      );
    }

    const checklistResults: SearchResult[] = [];
    const walkItems = (nodes: ChecklistItemNode[], checklist: ChecklistWithItems): void => {
      for (const node of nodes) {
        if (matches(node.label)) {
          checklistResults.push({
            ...baseMeta,
            type: "checklist",
            id: node.id,
            title: node.label,
            snippet: `In checklist: ${checklist.title}`,
            tab: "checklists",
            tags: [],
            meta: checklist.title,
            updated_at: node.updated_at,
          });
        }
        walkItems(node.children, checklist);
      }
    };
    for (const checklist of ws.checklists) walkItems(checklist.items, checklist);
    checklistResults.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    for (const result of checklistResults) add("checklist", result, perType);

    for (const item of [...ws.inbox].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
      if (!matches(item.content)) continue;
      add(
        "inbox",
        {
          ...baseMeta,
          type: "inbox",
          id: item.id,
          title: firstLineTitle(item.content, 80),
          snippet: makeSnippet(item.content, query),
          tab: "inbox",
          tags: [],
          meta: HINT_LABELS[item.item_type_hint] ?? "Note",
          updated_at: item.created_at,
        },
        perType,
      );
    }
  }

  if (!projectId) {
    for (const item of [...st.inbox].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
      if (!matches(item.content)) continue;
      add(
        "inbox",
        {
          type: "inbox",
          id: item.id,
          project_id: "",
          project_name: "Global inbox",
          project_color: "marigold",
          title: firstLineTitle(item.content, 80),
          snippet: makeSnippet(item.content, query),
          tab: "inbox",
          tags: [],
          meta: HINT_LABELS[item.item_type_hint] ?? "Note",
          updated_at: item.created_at,
        },
        perType,
      );
    }
  }

  const typeOrder: Record<SearchResultType, number> = { project: 0, prompt: 1, idea: 2, card: 3, checklist: 4, inbox: 5 };
  let results = (Object.keys(groups) as SearchResultType[]).flatMap((type) => groups[type]);
  results.sort((a, b) => typeOrder[a.type] - typeOrder[b.type] || b.updated_at.localeCompare(a.updated_at));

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

  if (tagFilter) {
    results = results.filter((result) => result.tags.some((tag) => tag.toLowerCase() === tagFilter));
  }
  return { query, results: results.slice(0, 80), tags: allTags.slice(0, 30) };
}

/* --------------------------------- Dispatch --------------------------------- */

async function route(st: LocalState, method: string, segs: string[], url: URL, payload: unknown): Promise<LocalResult> {
  const body: Dict = isDict(payload) ? payload : {};
  const ok = (data: unknown, sync: SyncRequest[] = [], status = 200): LocalResult => ({ status, data, sync });
  const sync = (req: SyncRequest): SyncRequest[] => [req];
  const addProject = async (ws: Workspace): Promise<ProjectSummary> => {
    const next = recalcWorkspace(ws);
    st.workspaces.set(next.project.id, next);
    st.projects.unshift(next.project);
    await Promise.all([persistWorkspace(next.project.id), persistProjects()]);
    return next.project;
  };
  const tombstone = async (kind: "projects" | "inbox", id: string): Promise<void> => {
    st.tombstones[kind][id] = nowIso();
    await persistTombstones();
  };

  /* ---------------------------------- Health --------------------------------- */
  if (method === "GET" && segs[0] === "health") return ok({ ok: true, app: "devpad", time: nowIso() });

  /* --------------------------------- Sample ---------------------------------- */
  if (method === "POST" && segs[0] === "sample-project" && segs.length === 1) {
    const sample = buildSampleProject();
    const ws = sample.workspace;
    ws.project.slug = uniqueSlug(st.projects, ws.project.name);
    const saved = await addProject(ws);
    const fileBytes = new Uint8Array(sample.file.bytes);
    const fileBuffer = fileBytes.buffer.slice(fileBytes.byteOffset, fileBytes.byteOffset + fileBytes.byteLength) as ArrayBuffer;
    const fileBlob = new Blob([fileBuffer], { type: sample.file.mime });
    await cacheResourceBlob(sample.file.resource.id, fileBlob, sample.file.mime);
    return ok(
      { project: clone(saved) },
      [
        { method: "POST", path: "/api/sample-project" },
        {
          method: "POST",
          path: `/api/projects/${ws.project.id}/resources/upload`,
          upload: {
            resourceId: sample.file.resource.id,
            projectId: ws.project.id,
            filename: sample.file.title,
            mime: sample.file.mime,
            blob: fileBlob,
          },
        },
      ],
      201,
    );
  }

  /* --------------------------------- Projects -------------------------------- */
  if (segs[0] === "projects" && segs.length === 1) {
    if (method === "GET") {
      const list = [...st.projects].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return ok({ projects: clone(list) });
    }
    if (method === "POST") {
      const name = trim(body.name);
      if (!name) fail(400, "Invalid input. name: Give the project a name.");
      if (name.length > 120) fail(400, "Invalid input. name: Keep the name under 120 characters.");
      const id = typeof body.id === "string" && body.id.length >= 6 ? body.id : newUuid();
      if (st.projects.some((project) => project.id === id)) fail(409, "A project with that id already exists.");
      const ts = nowIso();
      const slug = uniqueSlug(st.projects, name);
      const project: ProjectSummary = {
        id,
        name,
        slug,
        summary: asString(body.summary).trim().slice(0, 2000),
        status: oneOf<ProjectStatus>(body.status, PROJECT_STATUSES, "building"),
        tech_stack: cleanList(body.tech_stack, 24),
        tags: cleanList(body.tags, 24),
        color: oneOf(body.color, COLOR_KEYS, "marigold"),
        created_at: ts,
        updated_at: ts,
        progress: 0,
        counts: zeroCounts(),
      };
      const columns: BoardColumn[] = DEFAULT_COLUMNS.map((column, index) => ({
        id: newUuid(),
        project_id: id,
        name: column.name,
        position: index + 1,
        is_done: column.is_done,
        created_at: ts,
      }));
      const ws: Workspace = {
        project,
        columns,
        inbox: [],
        prompts: [],
        milestones: [],
        ideas: [],
        cards: [],
        checklists: [],
        resources: [],
      };
      const saved = await addProject(ws);
      return ok(
        { project: clone(saved) },
        sync({
          method: "POST",
          path: "/api/projects",
          body: {
            id,
            name,
            summary: project.summary,
            status: project.status,
            tech_stack: project.tech_stack,
            tags: project.tags,
            color: project.color,
            column_ids: columns.map((column) => column.id),
          },
        }),
        201,
      );
    }
  }

  if (segs[0] === "projects" && segs.length === 2) {
    const ws = requireWorkspace(st, segs[1]);
    if (method === "GET") return ok(clone(ws));
    if (method === "PATCH") {
      const ts = nowIso();
      if (body.name !== undefined) {
        const name = trim(body.name);
        if (!name) fail(400, "Invalid input. name: Give the project a name.");
        ws.project.name = name.slice(0, 120);
      }
      if (body.summary !== undefined) ws.project.summary = asString(body.summary).trim().slice(0, 2000);
      if (body.status !== undefined) ws.project.status = oneOf<ProjectStatus>(body.status, PROJECT_STATUSES, ws.project.status);
      if (body.tech_stack !== undefined) ws.project.tech_stack = cleanList(body.tech_stack, 24);
      if (body.tags !== undefined) ws.project.tags = cleanList(body.tags, 24);
      if (body.color !== undefined) ws.project.color = oneOf(body.color, COLOR_KEYS, ws.project.color);
      const saved = await commitWorkspace(st, ws, ts);
      return ok(
        { project: clone(saved.project) },
        sync({
          method: "PATCH",
          path: `/api/projects/${ws.project.id}`,
          body: {
            ...(body.name !== undefined ? { name: ws.project.name } : {}),
            ...(body.summary !== undefined ? { summary: ws.project.summary } : {}),
            ...(body.status !== undefined ? { status: ws.project.status } : {}),
            ...(body.tech_stack !== undefined ? { tech_stack: ws.project.tech_stack } : {}),
            ...(body.tags !== undefined ? { tags: ws.project.tags } : {}),
            ...(body.color !== undefined ? { color: ws.project.color } : {}),
          },
        }),
      );
    }
    if (method === "DELETE") {
      const id = ws.project.id;
      const fileIds = ws.resources.filter((resource) => resource.kind === "file").map((resource) => resource.id);
      st.workspaces.delete(id);
      st.projects = st.projects.filter((project) => project.id !== id);
      st.tombstones.projects[id] = nowIso();
      await Promise.all([deleteWorkspaceRecord(id), persistProjects(), persistTombstones()]);
      await Promise.all(fileIds.map((fileId) => removeCachedResource(fileId)));
      return ok({ ok: true }, sync({ method: "DELETE", path: `/api/projects/${id}` }));
    }
  }

  /* ------------------------------- Project import ----------------------------- */
  if (method === "POST" && segs[0] === "import" && segs.length === 1) {
    const prepared = prepareImport(payload);
    if (!prepared.ok) fail(400, prepared.error);
    const data = prepared.data;
    const id = data.project.id;
    if (st.projects.some((project) => project.id === id)) fail(409, "That project already exists.");
    const project: ProjectSummary = {
      ...data.project,
      slug: uniqueSlug(st.projects, data.project.slug || data.project.name),
      progress: 0,
      counts: zeroCounts(),
    };
    const ws: Workspace = {
      project,
      columns: data.columns,
      milestones: data.milestones,
      cards: data.cards,
      ideas: data.ideas,
      prompts: data.prompts,
      checklists: data.checklists,
      inbox: data.inbox,
      resources: data.resources,
    };
    const importedData = { ...data, project: { ...data.project, slug: project.slug } };
    const envelope = toImportEnvelope(importedData);
    if (JSON.stringify(envelope).length > MAX_BACKUP_BYTES) {
      fail(413, "That backup is larger than 5 MB.");
    }
    const saved = await addProject(ws);
    return ok(
      {
        project: clone(saved),
        imported: importCounts(importedData),
        skipped_files: data.skipped_files,
      },
      sync({ method: "POST", path: "/api/import", body: envelope }),
      201,
    );
  }

  /* ---------------------------- Project sub-resources ------------------------- */
  if (segs[0] === "projects" && segs.length === 3) {
    const projectId = segs[1];
    const ws = requireWorkspace(st, projectId);
    const resource = segs[2];
    const ts = nowIso();

    if (resource === "prompts" && method === "POST") {
      const title = trim(body.title);
      if (!title) fail(400, "Invalid input. title: Give the prompt a title.");
      const id = typeof body.id === "string" && body.id.length >= 6 ? body.id : newUuid();
      const prompt: Prompt = {
        id,
        project_id: projectId,
        title: title.slice(0, 140),
        body: asString(body.body).slice(0, 60000),
        tags: cleanList(body.tags, 20),
        target_tool: trim(body.target_tool).slice(0, 60),
        version: 1,
        parent_prompt_id: null,
        created_at: ts,
        updated_at: ts,
      };
      ws.prompts.unshift(prompt);
      await commitWorkspace(st, ws, ts);
      return ok(
        { prompt: clone(prompt) },
        sync({
          method: "POST",
          path: `/api/projects/${projectId}/prompts`,
          body: { id, title: prompt.title, body: prompt.body, tags: prompt.tags, target_tool: prompt.target_tool },
        }),
        201,
      );
    }

    if (resource === "ideas" && method === "POST") {
      const title = trim(body.title);
      if (!title) fail(400, "Invalid input. title: Give the idea a title.");
      const id = typeof body.id === "string" && body.id.length >= 6 ? body.id : newUuid();
      const idea: Idea = {
        id,
        project_id: projectId,
        title: title.slice(0, 160),
        description_md: asString(body.description_md).slice(0, 20000),
        priority: oneOf<Priority>(body.priority, PRIORITIES, "nice"),
        effort: oneOf<Effort>(body.effort, EFFORTS, "M"),
        status: "open",
        promoted_card_id: null,
        created_at: ts,
        updated_at: ts,
      };
      ws.ideas.unshift(idea);
      await commitWorkspace(st, ws, ts);
      return ok(
        { idea: clone(idea) },
        sync({
          method: "POST",
          path: `/api/projects/${projectId}/ideas`,
          body: {
            id,
            title: idea.title,
            description_md: idea.description_md,
            priority: idea.priority,
            effort: idea.effort,
          },
        }),
        201,
      );
    }

    if (resource === "columns" && method === "POST") {
      const name = trim(body.name);
      if (!name) fail(400, "Invalid input. name: Give the column a name.");
      const id = typeof body.id === "string" && body.id.length >= 6 ? body.id : newUuid();
      const column: BoardColumn = {
        id,
        project_id: projectId,
        name: name.slice(0, 40),
        position: Math.max(0, ...ws.columns.map((entry) => entry.position)) + 1,
        is_done: false,
        created_at: ts,
      };
      ws.columns.push(column);
      await commitWorkspace(st, ws, ts);
      return ok(
        { column: clone(column) },
        sync({ method: "POST", path: `/api/projects/${projectId}/columns`, body: { id, name: column.name } }),
        201,
      );
    }

    if (resource === "milestones" && method === "POST") {
      const title = trim(body.title);
      if (!title) fail(400, "Invalid input. title: Give the milestone a title.");
      const startDate = emptyToNull(body.start_date);
      const targetDate = emptyToNull(body.target_date);
      if (startDate && !isDay(startDate)) fail(400, "Use a date in YYYY-MM-DD format.");
      if (targetDate && !isDay(targetDate)) fail(400, "Use a date in YYYY-MM-DD format.");
      if (startDate && targetDate && targetDate < startDate) {
        fail(400, "The target date must be on or after the start date.");
      }
      const id = typeof body.id === "string" && body.id.length >= 6 ? body.id : newUuid();
      const milestone: Milestone = {
        id,
        project_id: projectId,
        title: title.slice(0, 80),
        description: asString(body.description).trim().slice(0, 2000),
        start_date: startDate,
        target_date: targetDate,
        sort_order: Math.max(0, ...ws.milestones.map((entry) => entry.sort_order)) + 1,
        created_at: ts,
        updated_at: ts,
      };
      ws.milestones.push(milestone);
      await commitWorkspace(st, ws, ts);
      return ok(
        { milestone: clone(milestone) },
        sync({
          method: "POST",
          path: `/api/projects/${projectId}/milestones`,
          body: { id, title: milestone.title, description: milestone.description, start_date: milestone.start_date, target_date: milestone.target_date },
        }),
        201,
      );
    }

    if (resource === "cards" && method === "POST") {
      const title = trim(body.title);
      if (!title) fail(400, "Invalid input. title: Give the card a title.");
      const id = typeof body.id === "string" && body.id.length >= 6 ? body.id : newUuid();
      const columns = [...ws.columns].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
      const chosenColumn = body.column_id
        ? columns.find((column) => column.id === body.column_id)
        : columns[0];
      if (!chosenColumn) {
        fail(body.column_id ? 404 : 409, body.column_id ? "Column not found. It may have been deleted." : "This project has no board columns yet.");
      }
      let milestoneId: string | null = null;
      if (body.milestone_id) {
        const milestone = ws.milestones.find((entry) => entry.id === body.milestone_id);
        if (!milestone) fail(404, "Milestone not found. It may have been deleted.");
        milestoneId = milestone.id;
      }
      const card: KanbanCard = {
        id,
        project_id: projectId,
        column_id: chosenColumn.id,
        milestone_id: milestoneId,
        title: title.slice(0, 160),
        description_md: asString(body.description_md).slice(0, 20000),
        position: Math.max(0, ...ws.cards.filter((entry) => entry.column_id === chosenColumn.id).map((entry) => entry.position)) + 1,
        tags: cleanList(body.tags, 20),
        created_at: ts,
        updated_at: ts,
      };
      ws.cards.push(card);
      await commitWorkspace(st, ws, ts);
      return ok(
        { card: clone(card) },
        sync({
          method: "POST",
          path: `/api/projects/${projectId}/cards`,
          body: {
            id,
            title: card.title,
            description_md: card.description_md,
            column_id: card.column_id,
            milestone_id: card.milestone_id,
            tags: card.tags,
          },
        }),
        201,
      );
    }

    if (resource === "checklists" && method === "POST") {
      const title = trim(body.title);
      if (!title) fail(400, "Invalid input. title: Give the checklist a title.");
      const id = typeof body.id === "string" && body.id.length >= 6 ? body.id : newUuid();
      const checklist: ChecklistWithItems = {
        id,
        project_id: projectId,
        title: title.slice(0, 80),
        position: Math.max(0, ...ws.checklists.map((entry) => entry.position)) + 1,
        created_at: ts,
        updated_at: ts,
        items: [],
      };
      ws.checklists.push(checklist);
      await commitWorkspace(st, ws, ts);
      return ok(
        { checklist: clone(checklist) },
        sync({ method: "POST", path: `/api/projects/${projectId}/checklists`, body: { id, title: checklist.title } }),
        201,
      );
    }

  }

  if (segs[0] === "projects" && segs.length === 4) {
    const projectId = segs[1];
    const ws = requireWorkspace(st, projectId);
    const ts = nowIso();
    const action = segs[3];

    if (segs[2] === "resources" && action === "link" && method === "POST") {
      const url = safeHttpUrl(body.url);
      if (!url) fail(400, "Links must start with http:// or https://.");
      const id = typeof body.id === "string" && body.id.length >= 6 ? body.id : newUuid();
      const titleInput = trim(body.title);
      const title = (titleInput.length > 0 ? titleInput : new URL(url).hostname.replace(/^www\./, "")).slice(0, 160);
      const resourceEntry: Resource = {
        id,
        project_id: projectId,
        kind: "link",
        title,
        url_or_path: url,
        mime_type: "",
        size_bytes: 0,
        created_at: ts,
      };
      ws.resources.unshift(resourceEntry);
      await commitWorkspace(st, ws, ts);
      return ok(
        { resource: clone(resourceEntry) },
        sync({ method: "POST", path: `/api/projects/${projectId}/resources/link`, body: { id, title, url } }),
        201,
      );
    }

    if (segs[2] === "cards" && action === "reorder" && method === "POST") {
      const entries = Array.isArray(body.cards) ? body.cards.filter(isDict) : [];
      for (const entry of entries) {
        const card = ws.cards.find((item) => item.id === entry.id);
        if (!card) fail(400, "A card in this move does not belong to this project.");
        const column = ws.columns.find((item) => item.id === entry.column_id);
        if (!column) fail(400, "A card was moved to a column outside this project.");
        card.column_id = column.id;
        card.position = typeof entry.position === "number" && Number.isFinite(entry.position) ? entry.position : card.position;
        card.updated_at = ts;
      }
      await commitWorkspace(st, ws, ts);
      return ok(
        { ok: true },
        sync({
          method: "POST",
          path: `/api/projects/${projectId}/cards/reorder`,
          body: { cards: entries.map((entry) => ({ id: entry.id, column_id: entry.column_id, position: entry.position })) },
        }),
      );
    }

    if (segs[2] === "milestones" && action === "order" && method === "PUT") {
      const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === "string") : [];
      const existing = new Set(ws.milestones.map((milestone) => milestone.id));
      if (ids.length !== existing.size || !ids.every((id) => existing.has(id))) {
        fail(400, "The milestone order must list every milestone in this project once.");
      }
      for (const [index, id] of ids.entries()) {
        const milestone = ws.milestones.find((entry) => entry.id === id);
        if (milestone) {
          milestone.sort_order = index + 1;
          milestone.updated_at = ts;
        }
      }
      ws.milestones.sort((a, b) => a.sort_order - b.sort_order);
      await commitWorkspace(st, ws, ts);
      return ok({ ok: true }, sync({ method: "PUT", path: `/api/projects/${projectId}/milestones/order`, body: { ids } }));
    }
  }

  /* ----------------------------------- Inbox --------------------------------- */
  if (segs[0] === "inbox" && segs.length === 1) {
    if (method === "GET") return ok({ items: clone([...st.inbox].sort((a, b) => b.created_at.localeCompare(a.created_at))) });
    if (method === "POST") {
      const content = trim(body.content);
      if (!content) fail(400, "Invalid input. content: Write something to capture.");
      if (content.length > 20000) fail(400, "Invalid input. content: Keep a capture under 20,000 characters.");
      const id = typeof body.id === "string" && body.id.length >= 6 ? body.id : newUuid();
      const ts = nowIso();
      const hint = body.item_type_hint !== undefined ? oneOf<InboxHint>(body.item_type_hint, INBOX_HINTS, detectHint(content)) : detectHint(content);
      const projectId = typeof body.project_id === "string" && body.project_id.length > 0 ? body.project_id : null;
      if (projectId) {
        const ws = requireWorkspace(st, projectId);
        const item: InboxItem = { id, project_id: projectId, content, item_type_hint: hint, created_at: ts };
        ws.inbox.unshift(item);
        await commitWorkspace(st, ws, ts);
        return ok(
          { item: clone(item) },
          sync({ method: "POST", path: "/api/inbox", body: { id, project_id: projectId, content, item_type_hint: hint } }),
          201,
        );
      }
      const item: InboxItem = { id, project_id: null, content, item_type_hint: hint, created_at: ts };
      st.inbox.unshift(item);
      await persistInbox();
      return ok(
        { item: clone(item) },
        sync({ method: "POST", path: "/api/inbox", body: { id, project_id: null, content, item_type_hint: hint } }),
        201,
      );
    }
  }

  if (segs[0] === "inbox" && segs.length === 2) {
    const id = segs[1];
    const locate = (): { item: InboxItem; ws: Workspace | null } | null => {
      const globalItem = st.inbox.find((item) => item.id === id);
      if (globalItem) return { item: globalItem, ws: null };
      for (const ws of st.workspaces.values()) {
        const item = ws.inbox.find((entry) => entry.id === id);
        if (item) return { item, ws };
      }
      return null;
    };
    const found = locate();
    if (!found) fail(404, "Inbox item not found. It may have been deleted.");
    const { item, ws } = found;
    if (method === "PATCH") {
      if (body.content !== undefined) {
        const content = trim(body.content);
        if (!content) fail(400, "Invalid input. content: Write something to capture.");
        item.content = content.slice(0, 20000);
      }
      if (body.item_type_hint !== undefined) item.item_type_hint = oneOf<InboxHint>(body.item_type_hint, INBOX_HINTS, item.item_type_hint);
      if (ws) await commitWorkspace(st, ws, nowIso());
      else await persistInbox();
      return ok(
        { item: clone(item) },
        sync({ method: "PATCH", path: `/api/inbox/${id}`, body: { content: item.content, item_type_hint: item.item_type_hint } }),
      );
    }
    if (method === "DELETE") {
      if (ws) {
        ws.inbox = ws.inbox.filter((entry) => entry.id !== id);
        await commitWorkspace(st, ws, nowIso());
      } else {
        st.inbox = st.inbox.filter((entry) => entry.id !== id);
        await Promise.all([persistInbox(), tombstone("inbox", id)]);
      }
      return ok({ ok: true }, sync({ method: "DELETE", path: `/api/inbox/${id}` }));
    }
  }

  if (segs[0] === "inbox" && segs.length === 3 && segs[2] === "convert" && method === "POST") {
    const id = segs[1];
    const type = body.type;
    if (type !== "idea" && type !== "prompt" && type !== "card" && type !== "checklist") {
      fail(400, "Invalid input. type: Choose what to convert this capture into.");
    }
    let item: InboxItem | undefined = st.inbox.find((entry) => entry.id === id);
    let sourceWs: Workspace | null = null;
    const fromGlobalInbox = Boolean(item);
    if (!item) {
      for (const ws of st.workspaces.values()) {
        const found = ws.inbox.find((entry) => entry.id === id);
        if (found) {
          item = found;
          sourceWs = ws;
          break;
        }
      }
    }
    if (!item) fail(404, "Inbox item not found. It may have been deleted.");
    const projectId = item.project_id ?? (typeof body.project_id === "string" ? body.project_id : undefined);
    if (!projectId) fail(400, "Choose a project before converting this capture.");
    const ws = requireWorkspace(st, projectId);
    const ts = nowIso();
    const content = item.content.trim();
    const title = firstLineTitle(content, 90);
    let created: Dict;
    let syncBody: Dict = { type, project_id: projectId };

    if (type === "idea") {
      const ideaId = typeof body.idea_id === "string" && body.idea_id.length >= 6 ? body.idea_id : newUuid();
      const idea: Idea = {
        id: ideaId,
        project_id: projectId,
        title,
        description_md: content,
        priority: "nice",
        effort: "M",
        status: "open",
        promoted_card_id: null,
        created_at: ts,
        updated_at: ts,
      };
      ws.ideas.unshift(idea);
      created = { id: ideaId, title };
      syncBody = { ...syncBody, idea_id: ideaId };
    } else if (type === "prompt") {
      const promptId = typeof body.prompt_id === "string" && body.prompt_id.length >= 6 ? body.prompt_id : newUuid();
      const prompt: Prompt = {
        id: promptId,
        project_id: projectId,
        title,
        body: content,
        tags: [],
        target_tool: "",
        version: 1,
        parent_prompt_id: null,
        created_at: ts,
        updated_at: ts,
      };
      ws.prompts.unshift(prompt);
      created = { id: promptId, title };
      syncBody = { ...syncBody, prompt_id: promptId };
    } else if (type === "card") {
      const columns = [...ws.columns].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
      if (columns.length === 0) fail(409, "This project has no board columns yet.");
      let column = typeof body.column_id === "string" ? columns.find((entry) => entry.id === body.column_id) : undefined;
      if (body.column_id && !column) fail(404, "Column not found. It may have been deleted.");
      column = column ?? columns[0];
      let milestoneId: string | null = null;
      if (typeof body.milestone_id === "string" && body.milestone_id.length > 0) {
        const milestone = ws.milestones.find((entry) => entry.id === body.milestone_id);
        if (!milestone) fail(404, "Milestone not found. It may have been deleted.");
        milestoneId = milestone.id;
      }
      const cardId = typeof body.card_id === "string" && body.card_id.length >= 6 ? body.card_id : newUuid();
      const card: KanbanCard = {
        id: cardId,
        project_id: projectId,
        column_id: column.id,
        milestone_id: milestoneId,
        title,
        description_md: content,
        position: Math.max(0, ...ws.cards.filter((entry) => entry.column_id === column.id).map((entry) => entry.position)) + 1,
        tags: [],
        created_at: ts,
        updated_at: ts,
      };
      ws.cards.push(card);
      created = { id: cardId, title };
      syncBody = { ...syncBody, card_id: cardId, column_id: column.id, milestone_id: milestoneId };
    } else {
      let checklistId: string | null = typeof body.checklist_id === "string" ? body.checklist_id : null;
      let newChecklistId: string | null = null;
      if (checklistId) {
        const checklist = ws.checklists.find((entry) => entry.id === checklistId);
        if (!checklist) fail(404, "Checklist not found. It may have been deleted.");
      } else {
        const position = Math.max(0, ...ws.checklists.map((entry) => entry.position)) + 1;
        newChecklistId = typeof body.new_checklist_id === "string" && body.new_checklist_id.length >= 6 ? body.new_checklist_id : newUuid();
        const checklist: ChecklistWithItems = {
          id: newChecklistId,
          project_id: projectId,
          title: "Tasks",
          position,
          created_at: ts,
          updated_at: ts,
          items: [],
        };
        ws.checklists.push(checklist);
        checklistId = newChecklistId;
      }
      const target = ws.checklists.find((entry) => entry.id === checklistId)!;
      const itemId = typeof body.checklist_item_id === "string" && body.checklist_item_id.length >= 6 ? body.checklist_item_id : newUuid();
      const label = truncate(content.replace(/\s+/g, " "), 160);
      const maxRoot = Math.max(0, ...target.items.map((node) => node.sort_order));
      const node: ChecklistItemNode = {
        id: itemId,
        checklist_id: target.id,
        parent_id: null,
        label,
        is_done: false,
        sort_order: maxRoot + 1,
        created_at: ts,
        updated_at: ts,
        children: [],
      };
      target.items = appendTree(target.items, null, node);
      target.updated_at = ts;
      created = {
        id: itemId,
        label,
        checklist: {
          id: target.id,
          project_id: target.project_id,
          title: target.title,
          position: target.position,
          created_at: target.created_at,
          updated_at: target.updated_at,
        },
      };
      syncBody = newChecklistId
        ? { ...syncBody, new_checklist_id: newChecklistId, checklist_item_id: itemId }
        : { ...syncBody, checklist_id: checklistId, checklist_item_id: itemId };
    }

    if (sourceWs) {
      sourceWs.inbox = sourceWs.inbox.filter((entry) => entry.id !== id);
      if (sourceWs.project.id !== ws.project.id) {
        sourceWs.project.updated_at = ts;
        st.workspaces.set(sourceWs.project.id, recalcWorkspace(sourceWs));
        await persistWorkspace(sourceWs.project.id);
      }
    } else {
      st.inbox = st.inbox.filter((entry) => entry.id !== id);
      if (fromGlobalInbox) {
        st.tombstones.inbox[id] = ts;
        await persistTombstones();
      }
      await persistInbox();
    }
    await commitWorkspace(st, ws, ts);
    return ok({ converted: created, type, project_id: projectId, inbox_id: id }, sync({ method: "POST", path: `/api/inbox/${id}/convert`, body: syncBody }));
  }

  /* ---------------------------------- Prompts -------------------------------- */
  if (segs[0] === "prompts" && segs.length === 2) {
    const id = segs[1];
    const ws = findWorkspaceBy(st, (entry) => entry.prompts.some((prompt) => prompt.id === id));
    if (!ws) fail(404, "Prompt not found. It may have been deleted.");
    const prompt = ws.prompts.find((entry) => entry.id === id)!;
    if (method === "PATCH") {
      if (ws.prompts.some((entry) => entry.parent_prompt_id === id)) {
        fail(409, "This version is history. Save a new version to make changes.");
      }
      const ts = nowIso();
      if (body.title !== undefined) {
        const title = trim(body.title);
        if (!title) fail(400, "Invalid input. title: Give the prompt a title.");
        prompt.title = title.slice(0, 140);
      }
      if (body.body !== undefined) prompt.body = asString(body.body).slice(0, 60000);
      if (body.tags !== undefined) prompt.tags = cleanList(body.tags, 20);
      if (body.target_tool !== undefined) prompt.target_tool = trim(body.target_tool).slice(0, 60);
      prompt.updated_at = ts;
      await commitWorkspace(st, ws, ts);
      return ok(
        { prompt: clone(prompt) },
        sync({
          method: "PATCH",
          path: `/api/prompts/${id}`,
          body: {
            ...(body.title !== undefined ? { title: prompt.title } : {}),
            ...(body.body !== undefined ? { body: prompt.body } : {}),
            ...(body.tags !== undefined ? { tags: prompt.tags } : {}),
            ...(body.target_tool !== undefined ? { target_tool: prompt.target_tool } : {}),
          },
        }),
      );
    }
    if (method === "DELETE") {
      const rootId = prompt.parent_prompt_id ?? id;
      ws.prompts = ws.prompts.filter((entry) => entry.id !== rootId && entry.parent_prompt_id !== rootId);
      await commitWorkspace(st, ws, nowIso());
      return ok({ ok: true }, sync({ method: "DELETE", path: `/api/prompts/${id}` }));
    }
  }

  if (segs[0] === "prompts" && segs.length === 3 && segs[2] === "versions" && method === "POST") {
    const id = segs[1];
    const ws = findWorkspaceBy(st, (entry) => entry.prompts.some((prompt) => prompt.id === id));
    if (!ws) fail(404, "Prompt not found. It may have been deleted.");
    const source = ws.prompts.find((entry) => entry.id === id)!;
    const rootId = source.parent_prompt_id ?? source.id;
    const versions = ws.prompts.filter((entry) => entry.id === rootId || entry.parent_prompt_id === rootId);
    const nextVersion = Math.max(...versions.map((entry) => entry.version), source.version) + 1;
    const ts = nowIso();
    const newId = typeof body.id === "string" && body.id.length >= 6 ? body.id : newUuid();
    const title = body.title !== undefined ? trim(body.title) : source.title;
    if (!title) fail(400, "Invalid input. title: Give the prompt a title.");
    const prompt: Prompt = {
      ...source,
      id: newId,
      parent_prompt_id: rootId,
      version: nextVersion,
      title: title.slice(0, 140),
      body: body.body !== undefined ? asString(body.body).slice(0, 60000) : source.body,
      tags: body.tags !== undefined ? cleanList(body.tags, 20) : [...source.tags],
      target_tool: body.target_tool !== undefined ? trim(body.target_tool).slice(0, 60) : source.target_tool,
      created_at: ts,
      updated_at: ts,
    };
    ws.prompts.unshift(prompt);
    await commitWorkspace(st, ws, ts);
    return ok(
      { prompt: clone(prompt) },
      sync({
        method: "POST",
        path: `/api/prompts/${id}/versions`,
        body: {
          id: newId,
          ...(body.title !== undefined ? { title: prompt.title } : {}),
          ...(body.body !== undefined ? { body: prompt.body } : {}),
          ...(body.tags !== undefined ? { tags: prompt.tags } : {}),
          ...(body.target_tool !== undefined ? { target_tool: prompt.target_tool } : {}),
        },
      }),
      201,
    );
  }

  /* ----------------------------------- Ideas --------------------------------- */
  if (segs[0] === "ideas" && segs.length === 2) {
    const id = segs[1];
    const ws = findWorkspaceBy(st, (entry) => entry.ideas.some((idea) => idea.id === id));
    if (!ws) fail(404, "Idea not found. It may have been deleted.");
    const idea = ws.ideas.find((entry) => entry.id === id)!;
    if (method === "PATCH") {
      const ts = nowIso();
      if (body.title !== undefined) {
        const title = trim(body.title);
        if (!title) fail(400, "Invalid input. title: Give the idea a title.");
        idea.title = title.slice(0, 160);
      }
      if (body.description_md !== undefined) idea.description_md = asString(body.description_md).slice(0, 20000);
      if (body.priority !== undefined) idea.priority = oneOf<Priority>(body.priority, PRIORITIES, idea.priority);
      if (body.effort !== undefined) idea.effort = oneOf<Effort>(body.effort, EFFORTS, idea.effort);
      if (body.status !== undefined) {
        let nextStatus: IdeaStatus = oneOf<IdeaStatus>(body.status, ["open", "done", "dropped", "promoted"], idea.status);
        if (nextStatus === "promoted") nextStatus = "open";
        if (nextStatus === "open" && idea.promoted_card_id && ws.cards.some((card) => card.id === idea.promoted_card_id)) {
          nextStatus = "promoted";
        }
        idea.status = nextStatus;
      }
      idea.updated_at = ts;
      await commitWorkspace(st, ws, ts);
      return ok(
        { idea: clone(idea) },
        sync({
          method: "PATCH",
          path: `/api/ideas/${id}`,
          body: {
            ...(body.title !== undefined ? { title: idea.title } : {}),
            ...(body.description_md !== undefined ? { description_md: idea.description_md } : {}),
            ...(body.priority !== undefined ? { priority: idea.priority } : {}),
            ...(body.effort !== undefined ? { effort: idea.effort } : {}),
            ...(body.status !== undefined ? { status: idea.status === "promoted" ? "open" : idea.status } : {}),
          },
        }),
      );
    }
    if (method === "DELETE") {
      ws.ideas = ws.ideas.filter((entry) => entry.id !== id);
      await commitWorkspace(st, ws, nowIso());
      return ok({ ok: true }, sync({ method: "DELETE", path: `/api/ideas/${id}` }));
    }
  }

  if (segs[0] === "ideas" && segs.length === 3 && segs[2] === "promote" && method === "POST") {
    const id = segs[1];
    const ws = findWorkspaceBy(st, (entry) => entry.ideas.some((idea) => idea.id === id));
    if (!ws) fail(404, "Idea not found. It may have been deleted.");
    const idea = ws.ideas.find((entry) => entry.id === id)!;
    if (idea.promoted_card_id && ws.cards.some((card) => card.id === idea.promoted_card_id)) {
      fail(409, "This idea is already on the board.");
    }
    const columns = [...ws.columns].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
    if (columns.length === 0) fail(409, "Add a board column before promoting ideas.");
    let column: BoardColumn | undefined;
    if (typeof body.column_id === "string" && body.column_id) {
      column = columns.find((entry) => entry.id === body.column_id);
      if (!column) fail(404, "Column not found. It may have been deleted.");
    } else {
      const open = columns.filter((entry) => !entry.is_done);
      column = open[1] ?? open[0] ?? columns[0];
    }
    let milestoneId: string | null = null;
    if (body.milestone_id !== undefined) {
      if (body.milestone_id !== null) {
        const milestone = ws.milestones.find((entry) => entry.id === body.milestone_id && entry.project_id === idea.project_id);
        if (!milestone) fail(404, "Milestone not found. It may have been deleted.");
        milestoneId = milestone.id;
      }
    } else {
      const firstMilestone = [...ws.milestones].sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at))[0];
      milestoneId = firstMilestone?.id ?? null;
    }
    const ts = nowIso();
    const cardId = typeof body.card_id === "string" && body.card_id.length >= 6 ? body.card_id : newUuid();
    const card: KanbanCard = {
      id: cardId,
      project_id: idea.project_id,
      column_id: column.id,
      milestone_id: milestoneId,
      title: idea.title,
      description_md: idea.description_md,
      position: Math.max(0, ...ws.cards.filter((entry) => entry.column_id === column.id).map((entry) => entry.position)) + 1,
      tags: idea.priority === "must" ? ["must-have"] : [],
      created_at: ts,
      updated_at: ts,
    };
    ws.cards.push(card);
    idea.status = "promoted";
    idea.promoted_card_id = cardId;
    idea.updated_at = ts;
    await commitWorkspace(st, ws, ts);
    return ok(
      {
        idea: clone(idea),
        card: clone(card),
        column_id: column.id,
        column_name: column.name,
        milestone_id: milestoneId,
      },
      sync({
        method: "POST",
        path: `/api/ideas/${id}/promote`,
        body: { column_id: column.id, milestone_id: milestoneId, card_id: cardId },
      }),
      201,
    );
  }

  /* ---------------------------------- Columns -------------------------------- */
  if (segs[0] === "columns" && segs.length === 2) {
    const id = segs[1];
    const ws = findWorkspaceBy(st, (entry) => entry.columns.some((column) => column.id === id));
    if (!ws) fail(404, "Column not found. It may have been deleted.");
    const column = ws.columns.find((entry) => entry.id === id)!;
    if (method === "PATCH") {
      const ts = nowIso();
      if (body.name !== undefined) {
        const name = trim(body.name);
        if (!name) fail(400, "Invalid input. name: Give the column a name.");
        column.name = name.slice(0, 40);
      }
      if (body.is_done !== undefined) column.is_done = Boolean(body.is_done);
      await commitWorkspace(st, ws, ts);
      return ok(
        { column: clone(column) },
        sync({ method: "PATCH", path: `/api/columns/${id}`, body: { ...(body.name !== undefined ? { name: column.name } : {}), ...(body.is_done !== undefined ? { is_done: column.is_done } : {}) } }),
      );
    }
    if (method === "DELETE") {
      const columns = [...ws.columns].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
      if (columns.length <= 1) fail(409, "A board needs at least one column.");
      const index = columns.findIndex((entry) => entry.id === id);
      const neighbor = columns[index - 1] ?? columns[index + 1];
      const moving = ws.cards
        .filter((card) => card.column_id === id)
        .sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
      const maxPosition = Math.max(0, ...ws.cards.filter((card) => card.column_id === neighbor.id).map((card) => card.position));
      const ts = nowIso();
      moving.forEach((card, cardIndex) => {
        card.column_id = neighbor.id;
        card.position = maxPosition + cardIndex + 1;
        card.updated_at = ts;
      });
      ws.columns = ws.columns.filter((entry) => entry.id !== id);
      await commitWorkspace(st, ws, ts);
      return ok({ ok: true, moved_to: neighbor.id, moved_cards: moving.length }, sync({ method: "DELETE", path: `/api/columns/${id}` }));
    }
  }

  if (segs[0] === "columns" && segs.length === 3 && segs[2] === "move" && method === "POST") {
    const id = segs[1];
    const ws = findWorkspaceBy(st, (entry) => entry.columns.some((column) => column.id === id));
    if (!ws) fail(404, "Column not found. It may have been deleted.");
    const direction = body.direction === "left" || body.direction === "up" ? "left" : "right";
    const columns = [...ws.columns].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
    const index = columns.findIndex((column) => column.id === id);
    const target = direction === "left" ? index - 1 : index + 1;
    if (index >= 0 && target >= 0 && target < columns.length) {
      [columns[index], columns[target]] = [columns[target], columns[index]];
      columns.forEach((column, position) => {
        column.position = position + 1;
      });
    }
    await commitWorkspace(st, ws, nowIso());
    return ok(
      { columns: clone([...ws.columns].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))) },
      sync({ method: "POST", path: `/api/columns/${id}/move`, body: { direction } }),
    );
  }

  /* -------------------------------- Milestones ------------------------------- */
  if (segs[0] === "milestones" && segs.length === 2) {
    const id = segs[1];
    const ws = findWorkspaceBy(st, (entry) => entry.milestones.some((milestone) => milestone.id === id));
    if (!ws) fail(404, "Milestone not found. It may have been deleted.");
    const milestone = ws.milestones.find((entry) => entry.id === id)!;
    if (method === "PATCH") {
      const nextStart = body.start_date !== undefined ? emptyToNull(body.start_date) : milestone.start_date;
      const nextTarget = body.target_date !== undefined ? emptyToNull(body.target_date) : milestone.target_date;
      if (nextStart && !isDay(nextStart)) fail(400, "Use a date in YYYY-MM-DD format.");
      if (nextTarget && !isDay(nextTarget)) fail(400, "Use a date in YYYY-MM-DD format.");
      if (nextStart && nextTarget && nextTarget < nextStart) fail(400, "The target date must be on or after the start date.");
      if (body.title !== undefined) {
        const title = trim(body.title);
        if (!title) fail(400, "Invalid input. title: Give the milestone a title.");
        milestone.title = title.slice(0, 80);
      }
      if (body.description !== undefined) milestone.description = asString(body.description).trim().slice(0, 2000);
      milestone.start_date = nextStart;
      milestone.target_date = nextTarget;
      const ts = nowIso();
      milestone.updated_at = ts;
      await commitWorkspace(st, ws, ts);
      return ok(
        { milestone: clone(milestone) },
        sync({
          method: "PATCH",
          path: `/api/milestones/${id}`,
          body: {
            ...(body.title !== undefined ? { title: milestone.title } : {}),
            ...(body.description !== undefined ? { description: milestone.description } : {}),
            ...(body.start_date !== undefined ? { start_date: nextStart } : {}),
            ...(body.target_date !== undefined ? { target_date: nextTarget } : {}),
          },
        }),
      );
    }
    if (method === "DELETE") {
      const ts = nowIso();
      ws.milestones = ws.milestones.filter((entry) => entry.id !== id);
      for (const card of ws.cards) {
        if (card.milestone_id === id) {
          card.milestone_id = null;
          card.updated_at = ts;
        }
      }
      await commitWorkspace(st, ws, ts);
      return ok({ ok: true }, sync({ method: "DELETE", path: `/api/milestones/${id}` }));
    }
  }

  /* ----------------------------------- Cards --------------------------------- */
  if (segs[0] === "cards" && segs.length === 2) {
    const id = segs[1];
    const ws = findWorkspaceBy(st, (entry) => entry.cards.some((card) => card.id === id));
    if (!ws) fail(404, "Card not found. It may have been deleted.");
    const card = ws.cards.find((entry) => entry.id === id)!;
    if (method === "PATCH") {
      const ts = nowIso();
      if (body.title !== undefined) {
        const title = trim(body.title);
        if (!title) fail(400, "Invalid input. title: Give the card a title.");
        card.title = title.slice(0, 160);
      }
      if (body.description_md !== undefined) card.description_md = asString(body.description_md).slice(0, 20000);
      if (body.tags !== undefined) card.tags = cleanList(body.tags, 20);
      if (body.milestone_id !== undefined) {
        if (body.milestone_id === null) card.milestone_id = null;
        else {
          const milestone = ws.milestones.find((entry) => entry.id === body.milestone_id && entry.project_id === card.project_id);
          if (!milestone) fail(404, "Milestone not found. It may have been deleted.");
          card.milestone_id = milestone.id;
        }
      }
      if (typeof body.column_id === "string" && body.column_id !== card.column_id) {
        const column = ws.columns.find((entry) => entry.id === body.column_id && entry.project_id === card.project_id);
        if (!column) fail(404, "Column not found. It may have been deleted.");
        const maxPosition = Math.max(0, ...ws.cards.filter((entry) => entry.column_id === column.id).map((entry) => entry.position));
        card.column_id = column.id;
        card.position = maxPosition + 1;
      }
      card.updated_at = ts;
      await commitWorkspace(st, ws, ts);
      return ok(
        { card: clone(card) },
        sync({
          method: "PATCH",
          path: `/api/cards/${id}`,
          body: {
            ...(body.title !== undefined ? { title: card.title } : {}),
            ...(body.description_md !== undefined ? { description_md: card.description_md } : {}),
            ...(body.tags !== undefined ? { tags: card.tags } : {}),
            ...(body.milestone_id !== undefined ? { milestone_id: card.milestone_id } : {}),
            ...(body.column_id !== undefined ? { column_id: card.column_id } : {}),
          },
        }),
      );
    }
    if (method === "DELETE") {
      const ts = nowIso();
      ws.cards = ws.cards.filter((entry) => entry.id !== id);
      for (const idea of ws.ideas) {
        if (idea.promoted_card_id === id) {
          idea.promoted_card_id = null;
          if (idea.status === "promoted") idea.status = "open";
          idea.updated_at = ts;
        }
      }
      await commitWorkspace(st, ws, ts);
      return ok({ ok: true }, sync({ method: "DELETE", path: `/api/cards/${id}` }));
    }
  }

  /* --------------------------------- Checklists ------------------------------ */
  if (segs[0] === "checklists" && segs.length === 2) {
    const id = segs[1];
    const ws = findWorkspaceBy(st, (entry) => entry.checklists.some((checklist) => checklist.id === id));
    if (!ws) fail(404, "Checklist not found. It may have been deleted.");
    const checklist = ws.checklists.find((entry) => entry.id === id)!;
    if (method === "PATCH") {
      const title = trim(body.title);
      if (!title) fail(400, "Invalid input. title: Give the checklist a title.");
      const ts = nowIso();
      checklist.title = title.slice(0, 80);
      checklist.updated_at = ts;
      await commitWorkspace(st, ws, ts);
      const { items: _items, ...base } = checklist;
      void _items;
      return ok({ checklist: clone(base) }, sync({ method: "PATCH", path: `/api/checklists/${id}`, body: { title: checklist.title } }));
    }
    if (method === "DELETE") {
      ws.checklists = ws.checklists.filter((entry) => entry.id !== id);
      await commitWorkspace(st, ws, nowIso());
      return ok({ ok: true }, sync({ method: "DELETE", path: `/api/checklists/${id}` }));
    }
  }

  if (segs[0] === "checklists" && segs.length === 3 && segs[2] === "items" && method === "POST") {
    const checklistId = segs[1];
    const ws = findWorkspaceBy(st, (entry) => entry.checklists.some((checklist) => checklist.id === checklistId));
    if (!ws) fail(404, "Checklist not found. It may have been deleted.");
    const checklist = ws.checklists.find((entry) => entry.id === checklistId)!;
    const label = trim(body.label);
    if (!label) fail(400, "Invalid input. label: Write the task text.");
    const parentId = typeof body.parent_id === "string" && body.parent_id.length > 0 ? body.parent_id : null;
    if (parentId) {
      const found = locateTreeItem(checklist.items, parentId);
      if (!found) fail(404, "Parent task not found. It may have been deleted.");
      if (found.item.parent_id) fail(400, "Sub-tasks can only be one level deep.");
    }
    const id = typeof body.id === "string" && body.id.length >= 6 ? body.id : newUuid();
    const ts = nowIso();
    const siblings = parentId ? (locateTreeItem(checklist.items, parentId)?.item.children ?? []) : checklist.items;
    const node: ChecklistItemNode = {
      id,
      checklist_id: checklistId,
      parent_id: parentId,
      label: label.slice(0, 300),
      is_done: false,
      sort_order: Math.max(0, ...siblings.map((entry) => entry.sort_order)) + 1,
      created_at: ts,
      updated_at: ts,
      children: [],
    };
    checklist.items = appendTree(checklist.items, parentId, node);
    checklist.updated_at = ts;
    await commitWorkspace(st, ws, ts);
    return ok(
      { item: clone(node) },
      sync({ method: "POST", path: `/api/checklists/${checklistId}/items`, body: { id, label: node.label, ...(parentId ? { parent_id: parentId } : {}) } }),
      201,
    );
  }

  if (segs[0] === "checklist-items" && segs.length === 2) {
    const id = segs[1];
    const ws = findWorkspaceBy(st, (entry) =>
      entry.checklists.some((checklist) => locateTreeItem(checklist.items, id) !== null),
    );
    if (!ws) fail(404, "Task not found. It may have been deleted.");
    const checklist = ws.checklists.find((entry) => locateTreeItem(entry.items, id) !== null)!;
    const found = locateTreeItem(checklist.items, id)!;
    if (method === "PATCH") {
      const ts = nowIso();
      if (body.label !== undefined) {
        const label = trim(body.label);
        if (!label) fail(400, "Invalid input. label: Write the task text.");
        found.item.label = label.slice(0, 300);
      }
      if (body.is_done !== undefined) found.item.is_done = Boolean(body.is_done);
      found.item.updated_at = ts;
      await commitWorkspace(st, ws, ts);
      return ok(
        { item: clone({ ...found.item, children: undefined }) },
        sync({
          method: "PATCH",
          path: `/api/checklist-items/${id}`,
          body: {
            ...(body.label !== undefined ? { label: found.item.label } : {}),
            ...(body.is_done !== undefined ? { is_done: found.item.is_done } : {}),
          },
        }),
      );
    }
    if (method === "DELETE") {
      checklist.items = removeTree(checklist.items, id);
      checklist.updated_at = nowIso();
      await commitWorkspace(st, ws, nowIso());
      return ok({ ok: true }, sync({ method: "DELETE", path: `/api/checklist-items/${id}` }));
    }
  }

  if (segs[0] === "checklist-items" && segs.length === 3 && segs[2] === "move" && method === "POST") {
    const id = segs[1];
    const ws = findWorkspaceBy(st, (entry) =>
      entry.checklists.some((checklist) => locateTreeItem(checklist.items, id) !== null),
    );
    if (!ws) fail(404, "Task not found. It may have been deleted.");
    const checklist = ws.checklists.find((entry) => locateTreeItem(entry.items, id) !== null)!;
    const found = locateTreeItem(checklist.items, id)!;
    const direction = body.direction === "up" || body.direction === "left" ? -1 : 1;
    const index = found.siblings.indexOf(found.item);
    const target = index + direction;
    if (index >= 0 && target >= 0 && target < found.siblings.length) {
      const ts = nowIso();
      [found.siblings[index], found.siblings[target]] = [found.siblings[target], found.siblings[index]];
      found.siblings.forEach((node, order) => {
        node.sort_order = order + 1;
        node.updated_at = ts;
      });
      checklist.updated_at = ts;
      await commitWorkspace(st, ws, ts);
    }
    return ok(
      { ok: true },
      sync({ method: "POST", path: `/api/checklist-items/${id}/move`, body: { direction: body.direction === "up" || body.direction === "left" ? "up" : "down" } }),
    );
  }

  /* --------------------------------- Resources ------------------------------- */
  if (segs[0] === "resources" && segs.length === 2) {
    const id = segs[1];
    const ws = findWorkspaceBy(st, (entry) => entry.resources.some((resource) => resource.id === id));
    if (!ws) fail(404, "Resource not found. It may have been deleted.");
    const resource = ws.resources.find((entry) => entry.id === id)!;
    if (method === "PATCH") {
      const ts = nowIso();
      if (body.title !== undefined) {
        const title = trim(body.title);
        if (!title) fail(400, "Invalid input. title: Give this resource a title.");
        resource.title = title.slice(0, 160);
      }
      if (body.url !== undefined) {
        if (resource.kind !== "link") fail(400, "Only links have editable URLs.");
        const url = safeHttpUrl(body.url);
        if (!url) fail(400, "Links must start with http:// or https://.");
        resource.url_or_path = url;
      }
      await commitWorkspace(st, ws, ts);
      return ok(
        { resource: clone(resource) },
        sync({
          method: "PATCH",
          path: `/api/resources/${id}`,
          body: { ...(body.title !== undefined ? { title: resource.title } : {}), ...(body.url !== undefined ? { url: resource.url_or_path } : {}) },
        }),
      );
    }
    if (method === "DELETE") {
      ws.resources = ws.resources.filter((entry) => entry.id !== id);
      await commitWorkspace(st, ws, nowIso());
      if (resource.kind === "file") await removeCachedResource(id);
      return ok({ ok: true }, sync({ method: "DELETE", path: `/api/resources/${id}` }));
    }
  }

  /* ----------------------------------- Search -------------------------------- */
  if (method === "GET" && segs[0] === "search") return ok(searchLocally(st, url));

  fail(404, "That API route does not exist.");
}

/* ------------------------------- Public entries ------------------------------ */

function parsePath(path: string): { url: URL; segs: string[] } {
  const url = new URL(path, "http://devpad.local");
  const segs = url.pathname
    .replace(/^\/api\/?/, "")
    .split("/")
    .filter(Boolean)
    .map((part) => decodeURIComponent(part));
  return { url, segs };
}

async function enqueueRequests(st: LocalState, requests: SyncRequest[]): Promise<void> {
  if (requests.length === 0) return;
  const entries: OutboxEntry[] = requests.map((request) => ({
    mutationId: newUuid(),
    method: request.method,
    path: request.path,
    ...(request.body !== undefined ? { body: request.body } : {}),
    ...(request.upload ? { upload: request.upload } : {}),
    createdAt: nowIso(),
  }));
  st.outbox.push(...entries);
  bumpEpoch();
  await persistOutbox();
  refreshStatusFromState();
}

/** Local read: answers GET requests from the on-device store. */
export async function handleLocalRequest(method: string, path: string, payload?: unknown): Promise<LocalResult> {
  return exclusive(async () => {
    const st = state();
    const { url, segs } = parsePath(path);
    return route(st, method.toUpperCase(), segs, url, payload);
  });
}

/** Local write: update the store first, then add the matching requests to the sync queue. */
export async function runLocalMutation<T>(method: string, path: string, payload?: unknown): Promise<T> {
  return exclusive(async () => {
    const st = state();
    const { url, segs } = parsePath(path);
    const result = await route(st, method.toUpperCase(), segs, url, payload);
    await enqueueRequests(st, result.sync);
    return result.data as T;
  });
}

/** Local file upload: store the blob, preview it offline, and queue the upload. */
export async function runLocalUpload(projectId: string, file: File): Promise<Resource> {
  return exclusive(async () => {
    const st = state();
    const ws = requireWorkspace(st, projectId);
    if (file.size === 0) throw new LocalApiError(400, "That file is empty.");
    if (file.size > MAX_UPLOAD_BYTES) throw new LocalApiError(413, "Files are limited to 10 MB.");
    const title = cleanLocalFileName(file.name || "file");
    const mime = resolveLocalFileType(title, file.type || "");
    if (!mime) throw new LocalApiError(415, "Unsupported file type. Upload an image, PDF, text, or code file.");
    const id = newUuid();
    const ts = nowIso();
    const resource: Resource = {
      id,
      project_id: projectId,
      kind: "file",
      title,
      url_or_path: `${projectId}/${id}`,
      mime_type: mime,
      size_bytes: file.size,
      created_at: ts,
    };
    ws.resources.unshift(resource);
    await commitWorkspace(st, ws, ts);
    await cacheResourceBlob(id, file, mime);
    await enqueueRequests(st, [
      {
        method: "POST",
        path: `/api/projects/${projectId}/resources/upload`,
        upload: { resourceId: id, projectId, filename: title, mime, blob: file },
      },
    ]);
    return clone(resource);
  });
}
