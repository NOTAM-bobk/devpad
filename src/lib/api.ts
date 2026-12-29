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

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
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
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(500, "The server sent an unexpected response.");
  }
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body: unknown = {}) => request<T>("POST", path, body),
  patch: <T>(path: string, body: unknown) => request<T>("PATCH", path, body),
  put: <T>(path: string, body: unknown) => request<T>("PUT", path, body),
  del: <T>(path: string) => request<T>("DELETE", path),
};

export const resourceFileUrl = (id: string, download = false): string =>
  `/api/resources/${id}/file${download ? "?download=1" : ""}`;

export const exportUrl = (projectId: string, format: "json" | "zip" | "brief"): string =>
  `/api/projects/${projectId}/export?format=${format}`;

export async function uploadResourceFile(projectId: string, file: File): Promise<Resource> {
  const form = new FormData();
  form.append("file", file);
  let response: Response;
  try {
    response = await fetch(`/api/projects/${projectId}/resources/upload`, { method: "POST", body: form });
  } catch {
    throw new ApiError(0, "Cannot reach the server. Check your connection and try again.");
  }
  if (!response.ok) throw await parseError(response);
  const data = (await response.json()) as { resource: Resource };
  return data.resource;
}

/* ------------------------- Response shapes (typed) ------------------------- */

export interface ProjectsResponse {
  projects: ProjectSummary[];
}
export interface ProjectResponse {
  project: ProjectSummary;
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
