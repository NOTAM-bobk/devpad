// Shared domain types and constants used by both the Worker API and the React app.

export const APP_NAME = "DevPad";

export const PROJECT_STATUSES = ["idea", "building", "paused", "shipped", "archived"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  idea: "Idea",
  building: "Building",
  paused: "Paused",
  shipped: "Shipped",
  archived: "Archived",
};

export const COLOR_KEYS = ["marigold", "teal", "sky", "violet", "rose", "lime"] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];

export const PROJECT_COLORS: Record<ColorKey, string> = {
  marigold: "#E8A62C",
  teal: "#2FA98C",
  sky: "#3D8BD9",
  violet: "#8266E8",
  rose: "#D4596B",
  lime: "#7FA33A",
};

export const isColorKey = (value: unknown): value is ColorKey =>
  typeof value === "string" && (COLOR_KEYS as readonly string[]).includes(value);

export const colorHex = (key: string): string =>
  isColorKey(key) ? PROJECT_COLORS[key] : PROJECT_COLORS.marigold;

export const INBOX_HINTS = ["note", "idea", "prompt", "task", "link"] as const;
export type InboxHint = (typeof INBOX_HINTS)[number];

export const HINT_LABELS: Record<InboxHint, string> = {
  note: "Note",
  idea: "Idea",
  prompt: "Prompt",
  task: "Task",
  link: "Link",
};

export const PRIORITIES = ["must", "nice", "later"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PRIORITY_LABELS: Record<Priority, string> = {
  must: "Must-have",
  nice: "Nice-to-have",
  later: "Later",
};

export const EFFORTS = ["S", "M", "L"] as const;
export type Effort = (typeof EFFORTS)[number];

export const EFFORT_LABELS: Record<Effort, string> = {
  S: "S · Small",
  M: "M · Medium",
  L: "L · Large",
};

export const IDEA_STATUSES = ["open", "promoted", "done", "dropped"] as const;
export type IdeaStatus = (typeof IDEA_STATUSES)[number];

export const IDEA_STATUS_LABELS: Record<IdeaStatus, string> = {
  open: "Open",
  promoted: "On the board",
  done: "Done",
  dropped: "Dropped",
};

export const TAB_KEYS = ["inbox", "prompts", "roadmap", "ideas", "checklists", "files"] as const;
export type TabKey = (typeof TAB_KEYS)[number];

export const DEFAULT_COLUMNS: ReadonlyArray<{ name: string; is_done: boolean }> = [
  { name: "Backlog", is_done: false },
  { name: "Next up", is_done: false },
  { name: "In progress", is_done: false },
  { name: "Testing", is_done: false },
  { name: "Done", is_done: true },
];

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export interface Project {
  id: string;
  name: string;
  slug: string;
  summary: string;
  status: ProjectStatus;
  tech_stack: string[];
  tags: string[];
  color: string;
  created_at: string;
  updated_at: string;
}

export interface ProjectCounts {
  prompts: number;
  ideas: number;
  cards: number;
  cards_done: number;
  checklist_items: number;
  checklist_done: number;
  inbox: number;
  resources: number;
  milestones: number;
  checklists: number;
}

export interface ProjectSummary extends Project {
  progress: number;
  counts: ProjectCounts;
}

export interface BoardColumn {
  id: string;
  project_id: string;
  name: string;
  position: number;
  is_done: boolean;
  created_at: string;
}

export interface InboxItem {
  id: string;
  project_id: string | null;
  content: string;
  item_type_hint: InboxHint;
  created_at: string;
}

export interface Prompt {
  id: string;
  project_id: string;
  title: string;
  body: string;
  tags: string[];
  target_tool: string;
  version: number;
  parent_prompt_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Milestone {
  id: string;
  project_id: string;
  title: string;
  description: string;
  start_date: string | null;
  target_date: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface Idea {
  id: string;
  project_id: string;
  title: string;
  description_md: string;
  priority: Priority;
  effort: Effort;
  status: IdeaStatus;
  promoted_card_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface KanbanCard {
  id: string;
  project_id: string;
  column_id: string;
  milestone_id: string | null;
  title: string;
  description_md: string;
  position: number;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface Checklist {
  id: string;
  project_id: string;
  title: string;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface ChecklistItem {
  id: string;
  checklist_id: string;
  parent_id: string | null;
  label: string;
  is_done: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface ChecklistItemNode extends ChecklistItem {
  children: ChecklistItemNode[];
}

export interface ChecklistWithItems extends Checklist {
  items: ChecklistItemNode[];
}

export interface Resource {
  id: string;
  project_id: string;
  kind: "file" | "link";
  title: string;
  url_or_path: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

export interface Workspace {
  project: ProjectSummary;
  columns: BoardColumn[];
  inbox: InboxItem[];
  prompts: Prompt[];
  milestones: Milestone[];
  ideas: Idea[];
  cards: KanbanCard[];
  checklists: ChecklistWithItems[];
  resources: Resource[];
}

export type SearchResultType = "project" | "prompt" | "idea" | "card" | "checklist" | "inbox";

export interface SearchResult {
  type: SearchResultType;
  id: string;
  project_id: string;
  project_name: string;
  project_color: string;
  title: string;
  snippet: string;
  tab: TabKey;
  tags: string[];
  meta: string;
  updated_at: string;
}

export interface SearchResponse {
  query: string;
  results: SearchResult[];
  tags: string[];
}

export interface InboxConversion {
  type: "idea" | "prompt" | "card" | "checklist";
  project_id?: string;
  column_id?: string;
  milestone_id?: string | null;
  checklist_id?: string | null;
}
