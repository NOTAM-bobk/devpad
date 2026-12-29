import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { InboxItem, ProjectSummary, SearchResponse, Workspace } from "../../shared/types";
import { api, ApiError, type InboxResponse, type ProjectsResponse } from "./api";

export const queryKeys = {
  projects: ["projects"] as const,
  workspace: (projectId: string) => ["workspace", projectId] as const,
  globalInbox: ["inbox-global"] as const,
  search: (query: string, projectId: string, tag: string) => ["search", query, projectId, tag] as const,
};

export function useProjects() {
  return useQuery<ProjectSummary[]>({
    queryKey: queryKeys.projects,
    queryFn: async () => (await api.get<ProjectsResponse>("/api/projects")).projects,
  });
}

export function useWorkspace(projectId: string | undefined) {
  return useQuery<Workspace>({
    queryKey: queryKeys.workspace(projectId ?? ""),
    queryFn: () => api.get<Workspace>(`/api/projects/${projectId}`),
    enabled: Boolean(projectId),
    retry: (failureCount, error) => {
      if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return false;
      return failureCount < 2;
    },
  });
}

export function useGlobalInbox() {
  return useQuery<InboxItem[]>({
    queryKey: queryKeys.globalInbox,
    queryFn: async () => (await api.get<InboxResponse>("/api/inbox")).items,
  });
}

export function useSearch(query: string, projectId: string, tag: string) {
  const params = new URLSearchParams();
  params.set("q", query);
  if (projectId) params.set("project_id", projectId);
  if (tag) params.set("tag", tag);
  return useQuery<SearchResponse>({
    queryKey: queryKeys.search(query, projectId, tag),
    queryFn: () => api.get<SearchResponse>(`/api/search?${params.toString()}`),
    enabled: query.trim().length > 0,
    placeholderData: keepPreviousData,
  });
}
