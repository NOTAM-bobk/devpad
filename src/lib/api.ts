import type {
  BoardColumn,
  ChecklistWithItems,
  Idea,
  InboxItem,
  KanbanCard,
  Milestone,
  ProjectSummary,
  Prompt,
  Resource,
  SearchResponse,
  Workspace,
} from "../../shared/types";
import { LocalApiError, runLocalMutation, runLocalUpload } from "./offline/local-api";
import { ensureHydrated, getStatus } from "./offline/store";
import { flushOutbox, localGet } from "./offline/sync";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function toApiError(error: unknown): ApiError {
  if (error instanceof LocalApiError) return new ApiError(error.status, error.message);
  if (error instanceof ApiError) return error;
  console.error("Local save failed", error);
  return new ApiError(500, "Could not save this change on this device. Free up storage and try again.");
}

/** Reads always come from the on-device store, which the sync engine keeps current. */
async function getRequest<T>(path: string): Promise<T> {
  await ensureHydrated();
  try {
    return await localGet<T>(path);
  } catch (error) {
    throw toApiError(error);
  }
}

/**
 * Writes apply to the on-device store first, then queue a cloud sync. The UI
 * updates immediately, with or without a connection.
 */
async function mutateRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  try {
    const data = await runLocalMutation<T>(method, path, body);
    if (navigator.onLine) void flushOutbox();
    return data;
  } catch (error) {
    throw toApiError(error);
  }
}

export const api = {
  get: <T>(path: string) => getRequest<T>(path),
  post: <T>(path: string, body: unknown = {}) => mutateRequest<T>("POST", path, body),
  patch: <T>(path: string, body: unknown) => mutateRequest<T>("PATCH", path, body),
  put: <T>(path: string, body: unknown) => mutateRequest<T>("PUT", path, body),
  del: <T>(path: string) => mutateRequest<T>("DELETE", path),
};

export async function uploadResourceFile(projectId: string, file: File): Promise<Resource> {
  try {
    const resource = await runLocalUpload(projectId, file);
    if (navigator.onLine) void flushOutbox();
    return resource;
  } catch (error) {
    throw toApiError(error);
  }
}

export function getPendingCount(): number {
  return getStatus().pending;
}

/* ------------------------- Response shapes (typed) ------------------------- */

export interface ProjectsResponse {
  projects: ProjectSummary[];
}
export interface ProjectResponse {
  project: ProjectSummary;
}
export interface ImportResponse {
  project: ProjectSummary;
  imported: Record<string, number>;
  skipped_files: number;
}
export interface InboxResponse {
  items: InboxItem[];
}
export interface InboxItemResponse {
  item: InboxItem;
}
export interface ConvertResponse {
  type: "idea" | "prompt" | "card" | "checklist";
  project_id: string;
  inbox_id: string;
  converted: { id: string; title?: string; label?: string };
}
export interface PromptResponse {
  prompt: Prompt;
}
export interface IdeaResponse {
  idea: Idea;
}
export interface PromoteResponse {
  idea: Idea;
  card: KanbanCard;
  column_id: string;
  column_name: string;
  milestone_id: string | null;
}
export interface ColumnResponse {
  column: BoardColumn;
}
export interface ColumnsResponse {
  columns: BoardColumn[];
}
export interface MilestoneResponse {
  milestone: Milestone;
}
export interface CardResponse {
  card: KanbanCard;
}
export interface ChecklistResponse {
  checklist: ChecklistWithItems;
}
export interface ResourceResponse {
  resource: Resource;
}
export type { SearchResponse, Workspace };
