// Row types and mappers: convert SQLite rows (JSON strings, 0/1 integers) into API objects.

import type {
  BoardColumn,
  Checklist,
  ChecklistItem,
  Effort,
  Idea,
  IdeaStatus,
  InboxHint,
  InboxItem,
  KanbanCard,
  Milestone,
  Priority,
  Project,
  ProjectStatus,
  Prompt,
  Resource,
} from "../../shared/types";
import { parseList } from "./util";

export interface ProjectRow {
  id: string;
  name: string;
  slug: string;
  summary: string;
  status: string;
  tech_stack: string;
  tags: string;
  color: string;
  created_at: string;
  updated_at: string;
}

export const mapProject = (row: ProjectRow): Project => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  summary: row.summary,
  status: row.status as ProjectStatus,
  tech_stack: parseList(row.tech_stack),
  tags: parseList(row.tags),
  color: row.color,
  created_at: row.created_at,
  updated_at: row.updated_at,
});

export interface ColumnRow {
  id: string;
  project_id: string;
  name: string;
  position: number;
  is_done: number;
  created_at: string;
}

export const mapColumn = (row: ColumnRow): BoardColumn => ({
  id: row.id,
  project_id: row.project_id,
  name: row.name,
  position: Number(row.position),
  is_done: Number(row.is_done) === 1,
  created_at: row.created_at,
});

export interface InboxRow {
  id: string;
  project_id: string | null;
  content: string;
  item_type_hint: string;
  created_at: string;
}

export const mapInboxItem = (row: InboxRow): InboxItem => ({
  id: row.id,
  project_id: row.project_id,
  content: row.content,
  item_type_hint: row.item_type_hint as InboxHint,
  created_at: row.created_at,
});

export interface PromptRow {
  id: string;
  project_id: string;
  title: string;
  body: string;
  tags: string;
  target_tool: string;
  version: number;
  parent_prompt_id: string | null;
  created_at: string;
  updated_at: string;
}

export const mapPrompt = (row: PromptRow): Prompt => ({
  id: row.id,
  project_id: row.project_id,
  title: row.title,
  body: row.body,
  tags: parseList(row.tags),
  target_tool: row.target_tool,
  version: Number(row.version),
  parent_prompt_id: row.parent_prompt_id,
  created_at: row.created_at,
  updated_at: row.updated_at,
});

export interface MilestoneRow {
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

export const mapMilestone = (row: MilestoneRow): Milestone => ({
  id: row.id,
  project_id: row.project_id,
  title: row.title,
  description: row.description,
  start_date: row.start_date,
  target_date: row.target_date,
  sort_order: Number(row.sort_order),
  created_at: row.created_at,
  updated_at: row.updated_at,
});

export interface IdeaRow {
  id: string;
  project_id: string;
  title: string;
  description_md: string;
  priority: string;
  effort: string;
  status: string;
  promoted_card_id: string | null;
  created_at: string;
  updated_at: string;
}

export const mapIdea = (row: IdeaRow): Idea => ({
  id: row.id,
  project_id: row.project_id,
  title: row.title,
  description_md: row.description_md,
  priority: row.priority as Priority,
  effort: row.effort as Effort,
  status: row.status as IdeaStatus,
  promoted_card_id: row.promoted_card_id,
  created_at: row.created_at,
  updated_at: row.updated_at,
});

export interface CardRow {
  id: string;
  project_id: string;
  column_id: string;
  milestone_id: string | null;
  title: string;
  description_md: string;
  position: number;
  tags: string;
  created_at: string;
  updated_at: string;
}

export const mapCard = (row: CardRow): KanbanCard => ({
  id: row.id,
  project_id: row.project_id,
  column_id: row.column_id,
  milestone_id: row.milestone_id,
  title: row.title,
  description_md: row.description_md,
  position: Number(row.position),
  tags: parseList(row.tags),
  created_at: row.created_at,
  updated_at: row.updated_at,
});

export interface ChecklistRow {
  id: string;
  project_id: string;
  title: string;
  position: number;
  created_at: string;
  updated_at: string;
}

export const mapChecklist = (row: ChecklistRow): Checklist => ({
  id: row.id,
  project_id: row.project_id,
  title: row.title,
  position: Number(row.position),
  created_at: row.created_at,
  updated_at: row.updated_at,
});

export interface ChecklistItemRow {
  id: string;
  checklist_id: string;
  parent_id: string | null;
  label: string;
  is_done: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export const mapChecklistItem = (row: ChecklistItemRow): ChecklistItem => ({
  id: row.id,
  checklist_id: row.checklist_id,
  parent_id: row.parent_id,
  label: row.label,
  is_done: Number(row.is_done) === 1,
  sort_order: Number(row.sort_order),
  created_at: row.created_at,
  updated_at: row.updated_at,
});

export interface ResourceRow {
  id: string;
  project_id: string;
  kind: string;
  title: string;
  url_or_path: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

export const mapResource = (row: ResourceRow): Resource => ({
  id: row.id,
  project_id: row.project_id,
  kind: row.kind === "link" ? "link" : "file",
  title: row.title,
  url_or_path: row.url_or_path,
  mime_type: row.mime_type,
  size_bytes: Number(row.size_bytes),
  created_at: row.created_at,
});
