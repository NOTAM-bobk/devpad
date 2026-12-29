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
import { ensureHydrated, getEpoch, getStatus } from "./offline/store";
import { applyServerGet, flushOutbox, localGet, refreshOnlineCache } from "./offline/sync";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function parseError(response: Response): Promise<ApiError> {
  let message = `Request failed (${response.status}). Try again.`;
  try {
    const data = (await response.json()) as { error?: { message?: string } };
    if (data?.error?.message) message = data.error.message;
  } catch {
    // keep the generic message
  }
  return new ApiError(response.status, message);
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(500, "The server sent an unexpected response.");
  }
}

/** Network-only request (used for online-only actions such as loading the sample project). */
async function requestRemote<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError(0, "Cannot reach the server. Check your connection and try again.");
  }
  if (!response.ok) throw await parseError(response);
  return parseResponse<T>(response);
}

/**
 * Reads use the local cache offline (or while edits wait to sync). When online
 * with an empty queue, the Worker answers and the local cache is refreshed.
 */
async function getRequest<T>(path: string): Promise<T> {
  await ensureHydrated();
  if (!navigator.onLine || getStatus().pending > 0) {
    try {
      return await localGet<T>(path);
    } catch (error) {
      throw toApiError(error);
    }
  }

  const epochAtStart = getEpoch();
  const headers: Record<string, string> = { Accept: "application/json" };
  let response: Response;
  try {
    response = await fetch(path, { method: "GET", headers });
  } catch {
    try {
      return await localGet<T>(path);
    } catch (error) {
      throw toApiError(error);
    }
  }
  if (!response.ok) throw await parseError(response);
  const data = await parseResponse<T>(response);
  void applyServerGet(path, data, epochAtStart).catch(() => undefined);
  return data;
}

function toApiError(error: unknown): ApiError {
  if (error instanceof LocalApiError) return new ApiError(error.status, error.message);
  if (error instanceof ApiError) return error;
  console.error("Local save failed", error);
  return new ApiError(500, "Could not save this change on this device. Free up storage and try again.");
}

/**
 * Writes always apply to the on-device store first, then queue the matching
 * requests for sync. The UI updates immediately, with or without a connection.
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
  post: <T>(path: string, body: unknown = {}) => {
    if (path === "/api/sample-project") {
      return sampleProjectRequest<T>();
    }
    return mutateRequest<T>("POST", path, body);
  },
  patch: <T>(path: string, body: unknown) => mutateRequest<T>("PATCH", path, body),
  put: <T>(path: string, body: unknown) => mutateRequest<T>("PUT", path, body),
  del: <T>(path: string) => mutateRequest<T>("DELETE", path),
};

async function sampleProjectRequest<T>(): Promise<T> {
  if (!navigator.onLine) {
    throw new ApiError(0, "Connect to the internet to add the sample project.");
  }
  const data = await requestRemote<T>("POST", "/api/sample-project", {});
  await refreshOnlineCache();
  return data;
}

export const resourceFileUrl = (id: string, download = false): string =>
  `/api/resources/${id}/file${download ? "?download=1" : ""}`;

export const exportUrl = (projectId: string, format: "json" | "zip" | "brief"): string =>
  `/api/projects/${projectId}/export?format=${format}`;

export async function uploadResourceFile(projectId: string, file: File): Promise<Resource> {
  try {
    const resource = await runLocalUpload(projectId, file);
    if (navigator.onLine) void flushOutbox();
    return resource;
  } catch (error) {
    throw toApiError(error);
  }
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
