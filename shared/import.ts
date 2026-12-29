// Parse and normalize a DevPad JSON backup so it can be imported safely.
// Shared by the Worker API and the browser offline engine.

import {
  COLOR_KEYS,
  DEFAULT_COLUMNS,
  EFFORTS,
  INBOX_HINTS,
  PRIORITIES,
  PROJECT_STATUSES,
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
  type Project,
  type ProjectStatus,
  type Prompt,
  type Resource,
} from "./types";

export const EXPORT_SCHEMA = "devpad.export.v1";
export const IMPORT_SCHEMA = "devpad.import.v1";
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024;

export interface NormalizedImport {
  project: Project;
  columns: BoardColumn[];
  milestones: Milestone[];
  cards: KanbanCard[];
  ideas: Idea[];
  prompts: Prompt[];
  checklists: ChecklistWithItems[];
  inbox: InboxItem[];
  resources: Resource[];
  skipped_files: number;
}

export type ImportResult = { ok: true; data: NormalizedImport } | { ok: false; error: string };

type Dict = Record<string, unknown>;

const isDict = (value: unknown): value is Dict =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const text = (value: unknown, max: number, fallback = ""): string => {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return (trimmed.length > 0 ? trimmed : fallback).slice(0, max);
};

const optionalText = (value: unknown, max: number, fallback = ""): string => {
  if (typeof value !== "string") return fallback;
  return value.slice(0, max);
};

const num = (value: unknown, fallback: number): number => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const isoOr = (value: unknown, fallback: string): string => {
  if (typeof value !== "string") return fallback;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? fallback : new Date(ms).toISOString();
};

const dayOrNull = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10) === trimmed ? trimmed : null;
};

const tagList = (value: unknown, max = 24): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const cleaned = entry.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= max) break;
  }
  return out;
};

const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

const ID_PATTERN = /^[A-Za-z0-9_-]{6,80}$/;

/** Map old ids to new ids. In preserve mode, valid original ids are kept. */
class IdMap {
  private readonly map = new Map<string, string>();
  private readonly used = new Set<string>();

  constructor(private readonly preserve: boolean) {}

  make(raw: unknown): string {
    const key = typeof raw === "string" ? raw : undefined;
    if (key && this.map.has(key)) return this.map.get(key)!;
    let next = "";
    if (this.preserve && key && ID_PATTERN.test(key) && !this.used.has(key)) next = key;
    else next = crypto.randomUUID();
    this.used.add(next);
    if (key) this.map.set(key, next);
    return next;
  }

  get(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    return this.map.get(raw) ?? null;
  }
}

function inferHint(content: string): InboxHint {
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
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function prepareImport(raw: unknown): ImportResult {
  if (!isDict(raw)) return { ok: false, error: "That file is not a DevPad backup." };
  const schema = typeof raw.schema === "string" ? raw.schema : "";
  if (schema !== EXPORT_SCHEMA && schema !== IMPORT_SCHEMA) {
    return { ok: false, error: "That file is not a DevPad backup. Choose a JSON export from DevPad." };
  }
  const rawProject = isDict(raw.project) ? raw.project : null;
  if (!rawProject) return { ok: false, error: "The backup has no project data." };
  const name = text(rawProject.name, 120);
  if (!name) return { ok: false, error: "The backup project has no name." };

  const now = new Date().toISOString();
  const preserve = schema === IMPORT_SCHEMA;
  const projectIds = new IdMap(preserve);
  const projectId = projectIds.make(rawProject.id);
  const createdAt = isoOr(rawProject.created_at, now);
  const updatedAt = isoOr(rawProject.updated_at, createdAt);

  const project: Project = {
    id: projectId,
    name,
    slug: text(rawProject.slug, 60, "project"),
    summary: optionalText(rawProject.summary, 2000).trim(),
    status: oneOf<ProjectStatus>(rawProject.status, PROJECT_STATUSES, "building"),
    tech_stack: tagList(rawProject.tech_stack, 30),
    tags: tagList(rawProject.tags, 30),
    color: oneOf(rawProject.color, COLOR_KEYS, "marigold"),
    created_at: createdAt,
    updated_at: updatedAt,
  };

  /* Columns */
  const columnIds = new IdMap(preserve);
  const rawColumns = asArray(raw.columns).slice(0, 30).filter(isDict);
  const columns: BoardColumn[] = rawColumns.map((entry, index) => ({
    id: columnIds.make(entry.id),
    project_id: projectId,
    name: text(entry.name, 40, `Column ${index + 1}`),
    position: num(entry.position, index + 1),
    is_done: entry.is_done === true || entry.is_done === 1,
    created_at: isoOr(entry.created_at, createdAt),
  }));
  if (columns.length === 0) {
    for (let index = 0; index < DEFAULT_COLUMNS.length; index += 1) {
      const fallback = DEFAULT_COLUMNS[index];
      columns.push({
        id: crypto.randomUUID(),
        project_id: projectId,
        name: fallback.name,
        position: index + 1,
        is_done: fallback.is_done,
        created_at: createdAt,
      });
    }
  }
  columns.sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
  const firstColumnId = columns[0].id;

  /* Milestones */
  const milestoneIds = new IdMap(preserve);
  const milestones: Milestone[] = asArray(raw.milestones)
    .slice(0, 100)
    .filter(isDict)
    .map((entry, index) => {
      const start = dayOrNull(entry.start_date);
      let target = dayOrNull(entry.target_date);
      if (start && target && target < start) target = start;
      return {
        id: milestoneIds.make(entry.id),
        project_id: projectId,
        title: text(entry.title, 80, "Milestone"),
        description: optionalText(entry.description, 2000).trim(),
        start_date: start,
        target_date: target,
        sort_order: num(entry.sort_order, index + 1),
        created_at: isoOr(entry.created_at, createdAt),
        updated_at: isoOr(entry.updated_at, createdAt),
      };
    });
  milestones.sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));

  /* Cards */
  const cardIds = new IdMap(preserve);
  const cards: KanbanCard[] = asArray(raw.cards)
    .slice(0, 1000)
    .filter(isDict)
    .map((entry, index) => ({
      id: cardIds.make(entry.id),
      project_id: projectId,
      column_id: columnIds.get(entry.column_id) ?? firstColumnId,
      milestone_id: milestoneIds.get(entry.milestone_id),
      title: text(entry.title, 160, "Untitled card"),
      description_md: optionalText(entry.description_md, 20000),
      position: num(entry.position, index + 1),
      tags: tagList(entry.tags, 20),
      created_at: isoOr(entry.created_at, createdAt),
      updated_at: isoOr(entry.updated_at, createdAt),
    }));
  cards.sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));

  /* Ideas */
  const ideaIds = new IdMap(preserve);
  const ideas: Idea[] = asArray(raw.ideas)
    .slice(0, 1000)
    .filter(isDict)
    .map((entry) => {
      const promoted = cardIds.get(entry.promoted_card_id);
      let status = oneOf<IdeaStatus>(entry.status, ["open", "promoted", "done", "dropped"], "open");
      if (status === "promoted" && !promoted) status = "open";
      return {
        id: ideaIds.make(entry.id),
        project_id: projectId,
        title: text(entry.title, 160, "Untitled idea"),
        description_md: optionalText(entry.description_md, 20000),
        priority: oneOf<Priority>(entry.priority, PRIORITIES, "nice"),
        effort: oneOf<Effort>(entry.effort, EFFORTS, "M"),
        status,
        promoted_card_id: promoted,
        created_at: isoOr(entry.created_at, createdAt),
        updated_at: isoOr(entry.updated_at, createdAt),
      };
    });

  /* Prompts + versions */
  const promptIds = new IdMap(preserve);
  const rawPrompts = asArray(raw.prompts).slice(0, 500).filter(isDict);
  for (const entry of rawPrompts) promptIds.make(entry.id);
  const prompts: Prompt[] = rawPrompts.map((entry) => {
    const id = promptIds.make(entry.id);
    let parent = promptIds.get(entry.parent_prompt_id);
    if (parent === id) parent = null;
    return {
      id,
      project_id: projectId,
      title: text(entry.title, 140, "Untitled prompt"),
      body: optionalText(entry.body, 60000),
      tags: tagList(entry.tags, 20),
      target_tool: text(entry.target_tool, 60),
      version: Math.max(1, Math.round(num(entry.version, 1))),
      parent_prompt_id: parent,
      created_at: isoOr(entry.created_at, createdAt),
      updated_at: isoOr(entry.updated_at, isoOr(entry.created_at, createdAt)) || createdAt || now,
    };
  });

  /* Checklists with nested items (one level of sub-tasks is kept) */
  const checklistIds = new IdMap(preserve);
  let checklists: ChecklistWithItems[] = asArray(raw.checklists)
    .slice(0, 100)
    .filter(isDict)
    .map((entry, index) => {
      const checklistId = checklistIds.make(entry.id);
      const itemIds = new IdMap(preserve);
      const stamp = isoOr(entry.created_at, createdAt);
      const updated = isoOr(entry.updated_at, createdAt);
      const parseItems = (items: unknown, parentId: string | null, depth: number): ChecklistItemNode[] =>
        asArray(items)
          .slice(0, 500)
          .filter(isDict)
          .map((item, itemIndex) => {
            const id = itemIds.make(item.id);
            const children = depth === 0 ? parseItems(item.children, id, 1) : [];
            return {
              id,
              checklist_id: checklistId,
              parent_id: parentId,
              label: text(item.label, 300, "Task"),
              is_done: item.is_done === true || item.is_done === 1,
              sort_order: num(item.sort_order, itemIndex + 1),
              created_at: isoOr(item.created_at, stamp),
              updated_at: isoOr(item.updated_at, updated),
              children,
            };
          });
      const items = parseItems(entry.items, null, 0);
      const sortTree = (nodes: ChecklistItemNode[]): void => {
        nodes.sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
        for (const node of nodes) sortTree(node.children);
      };
      sortTree(items);
      return {
        id: checklistId,
        project_id: projectId,
        title: text(entry.title, 80, "Checklist"),
        position: num(entry.position, index + 1),
        created_at: stamp,
        updated_at: updated,
        items,
      };
    });
  checklists.sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));

  /* Inbox (always becomes project inbox) */
  const inboxIds = new IdMap(preserve);
  const inbox: InboxItem[] = asArray(raw.inbox)
    .slice(0, 1000)
    .filter(isDict)
    .map((entry) => {
      const content = optionalText(entry.content, 20000).trim();
      return {
        id: inboxIds.make(entry.id),
        project_id: projectId,
        content,
        item_type_hint: oneOf<InboxHint>(entry.item_type_hint, INBOX_HINTS, inferHint(content)),
        created_at: isoOr(entry.created_at, now),
      };
    })
    .filter((item) => item.content.length > 0);
  inbox.sort((a, b) => b.created_at.localeCompare(a.created_at));

  /* Links only. Uploaded file bytes are not part of the JSON export. */
  const resourceIds = new IdMap(preserve);
  let skippedFiles = 0;
  const resources: Resource[] = [];
  for (const entry of asArray(raw.resources).slice(0, 1000).filter(isDict)) {
    if (entry.kind !== "link") {
      skippedFiles += 1;
      continue;
    }
    const url = safeHttpUrl(entry.url_or_path);
    if (!url) continue;
    resources.push({
      id: resourceIds.make(entry.id),
      project_id: projectId,
      kind: "link",
      title: text(entry.title, 160, new URL(url).hostname.replace(/^www\./, "")),
      url_or_path: url,
      mime_type: "",
      size_bytes: 0,
      created_at: isoOr(entry.created_at, now),
    });
  }
  resources.sort((a, b) => b.created_at.localeCompare(a.created_at));

  return {
    ok: true,
    data: { project, columns, milestones, cards, ideas, prompts, checklists, inbox, resources, skipped_files: skippedFiles },
  };
}

/** Envelope sent through the offline sync queue and accepted by POST /api/import. */
export function toImportEnvelope(data: NormalizedImport): Dict {
  return { schema: IMPORT_SCHEMA, ...data };
}

export function importCounts(data: NormalizedImport): Record<string, number> {
  const checklistItems = (nodes: ChecklistItemNode[]): number =>
    nodes.reduce((sum, node) => sum + 1 + checklistItems(node.children), 0);
  return {
    columns: data.columns.length,
    milestones: data.milestones.length,
    cards: data.cards.length,
    ideas: data.ideas.length,
    prompts: data.prompts.length,
    checklists: data.checklists.length,
    checklist_items: data.checklists.reduce((sum, list) => sum + checklistItems(list.items), 0),
    inbox: data.inbox.length,
    links: data.resources.length,
    skipped_files: data.skipped_files,
  };
}
