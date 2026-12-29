import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Idea, InboxHint, InboxItem, ProjectStatus, Prompt, Workspace } from "../../shared/types";
import {
  api,
  type ConvertResponse,
  type IdeaResponse,
  type InboxItemResponse,
  type ProjectResponse,
  type ProjectsResponse,
  type PromptResponse,
  type PromoteResponse,
} from "./api";
import { optimisticWorkspace, recalc, uid, type WorkspaceContext } from "./optimistic";
import { queryKeys } from "./queries";
import { detectHint } from "./utils";

/* --------------------------------- Projects -------------------------------- */

export interface ProjectInput {
  name: string;
  summary?: string;
  status?: ProjectStatus;
  tags?: string[];
  tech_stack?: string[];
  color?: string;
}

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ProjectInput) => api.post<ProjectResponse>("/api/projects", input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.projects });
    },
    onError: (error) => toast.error(error.message),
  });
}

export function useCreateSampleProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ProjectResponse>("/api/sample-project", {}),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.projects });
    },
    onError: (error) => toast.error(error.message),
  });
}

export function useUpdateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<ProjectInput>; successMessage?: string }) =>
      api.patch<ProjectResponse>(`/api/projects/${id}`, patch),
    onSuccess: (data, vars) => {
      qc.setQueryData<Workspace>(queryKeys.workspace(vars.id), (old) =>
        old ? { ...old, project: { ...old.project, ...data.project } } : old,
      );
      void qc.invalidateQueries({ queryKey: queryKeys.projects });
      void qc.invalidateQueries({ queryKey: queryKeys.workspace(vars.id) });
      if (vars.successMessage) toast.success(vars.successMessage);
    },
    onError: (error) => toast.error(error.message),
  });
}

export function useDeleteProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<{ ok: boolean }>(`/api/projects/${id}`),
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: queryKeys.workspace(id) });
      void qc.invalidateQueries({ queryKey: queryKeys.projects });
      toast.success("Project deleted");
    },
    onError: (error) => toast.error(error.message),
  });
}

/* ---------------------------- Inbox + conversion ---------------------------- */

interface CaptureVars {
  project_id: string | null;
  content: string;
  item_type_hint?: InboxHint;
}

interface CaptureContext {
  previous?: Workspace;
  previousGlobal?: InboxItem[];
  tempId: string;
}

export function useCapture() {
  const qc = useQueryClient();
  return useMutation<InboxItemResponse, Error, CaptureVars, CaptureContext>({
    mutationFn: (vars) => api.post<InboxItemResponse>("/api/inbox", vars),
    onMutate: async (vars) => {
      const content = vars.content.trim();
      const temp: InboxItem = {
        id: `temp-${uid()}`,
        project_id: vars.project_id,
        content,
        item_type_hint: vars.item_type_hint ?? detectHint(content),
        created_at: new Date().toISOString(),
      };
      if (vars.project_id) {
        await qc.cancelQueries({ queryKey: queryKeys.workspace(vars.project_id) });
        const previous = qc.getQueryData<Workspace>(queryKeys.workspace(vars.project_id));
        if (previous) {
          qc.setQueryData<Workspace>(
            queryKeys.workspace(vars.project_id),
            recalc({ ...previous, inbox: [temp, ...previous.inbox] }),
          );
        }
        return { previous, tempId: temp.id };
      }
      await qc.cancelQueries({ queryKey: queryKeys.globalInbox });
      const previousGlobal = qc.getQueryData<InboxItem[]>(queryKeys.globalInbox);
      qc.setQueryData<InboxItem[]>(queryKeys.globalInbox, (old) => [temp, ...(old ?? [])]);
      return { previousGlobal, tempId: temp.id };
    },
    onError: (error, vars, context) => {
      if (vars.project_id && context?.previous) {
        qc.setQueryData(queryKeys.workspace(vars.project_id), context.previous);
      }
      if (!vars.project_id && context?.previousGlobal) {
        qc.setQueryData(queryKeys.globalInbox, context.previousGlobal);
      }
      toast.error(error.message);
    },
    onSuccess: (data, vars, context) => {
      if (vars.project_id) {
        qc.setQueryData<Workspace>(queryKeys.workspace(vars.project_id), (old) =>
          old ? { ...old, inbox: old.inbox.map((item) => (item.id === context?.tempId ? data.item : item)) } : old,
        );
      } else {
        qc.setQueryData<InboxItem[]>(queryKeys.globalInbox, (old) =>
          (old ?? []).map((item) => (item.id === context?.tempId ? data.item : item)),
        );
      }
      void qc.invalidateQueries({ queryKey: queryKeys.projects });
    },
  });
}

export function useUpdateInboxItem(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, content, item_type_hint }: { id: string; content?: string; item_type_hint?: InboxHint }) =>
      api.patch<InboxItemResponse>(`/api/inbox/${id}`, { content, item_type_hint }),
    onMutate: async (vars) => {
      const apply = (item: InboxItem): InboxItem =>
        item.id === vars.id
          ? { ...item, content: vars.content ?? item.content, item_type_hint: vars.item_type_hint ?? item.item_type_hint }
          : item;
      if (projectId) {
        await qc.cancelQueries({ queryKey: queryKeys.workspace(projectId) });
        const previous = qc.getQueryData<Workspace>(queryKeys.workspace(projectId));
        if (previous) qc.setQueryData<Workspace>(queryKeys.workspace(projectId), { ...previous, inbox: previous.inbox.map(apply) });
        return { previous } as WorkspaceContext;
      }
      await qc.cancelQueries({ queryKey: queryKeys.globalInbox });
      const previousGlobal = qc.getQueryData<InboxItem[]>(queryKeys.globalInbox);
      qc.setQueryData<InboxItem[]>(queryKeys.globalInbox, (old) => (old ?? []).map(apply));
      return { previousGlobal } as { previousGlobal?: InboxItem[] };
    },
    onError: (error, _vars, context) => {
      const ctx = context as { previous?: Workspace; previousGlobal?: InboxItem[] } | undefined;
      if (projectId && ctx?.previous) qc.setQueryData(queryKeys.workspace(projectId), ctx.previous);
      if (!projectId && ctx?.previousGlobal) qc.setQueryData(queryKeys.globalInbox, ctx.previousGlobal);
      toast.error(error.message);
    },
    onSettled: () => {
      if (projectId) void qc.invalidateQueries({ queryKey: queryKeys.workspace(projectId) });
      else void qc.invalidateQueries({ queryKey: queryKeys.globalInbox });
    },
  });
}

export function useDeleteInboxItem(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<{ ok: boolean }>(`/api/inbox/${id}`),
    onMutate: async (id) => {
      if (projectId) {
        await qc.cancelQueries({ queryKey: queryKeys.workspace(projectId) });
        const previous = qc.getQueryData<Workspace>(queryKeys.workspace(projectId));
        if (previous) {
          qc.setQueryData<Workspace>(
            queryKeys.workspace(projectId),
            recalc({ ...previous, inbox: previous.inbox.filter((item) => item.id !== id) }),
          );
        }
        return { previous } as WorkspaceContext;
      }
      await qc.cancelQueries({ queryKey: queryKeys.globalInbox });
      const previousGlobal = qc.getQueryData<InboxItem[]>(queryKeys.globalInbox);
      qc.setQueryData<InboxItem[]>(queryKeys.globalInbox, (old) => (old ?? []).filter((item) => item.id !== id));
      return { previousGlobal } as { previousGlobal?: InboxItem[] };
    },
    onError: (error, _id, context) => {
      const ctx = context as { previous?: Workspace; previousGlobal?: InboxItem[] } | undefined;
      if (projectId && ctx?.previous) qc.setQueryData(queryKeys.workspace(projectId), ctx.previous);
      if (!projectId && ctx?.previousGlobal) qc.setQueryData(queryKeys.globalInbox, ctx.previousGlobal);
      toast.error(error.message);
    },
    onSuccess: () => {
      toast.success("Note deleted");
    },
    onSettled: () => {
      if (projectId) {
        void qc.invalidateQueries({ queryKey: queryKeys.workspace(projectId) });
        void qc.invalidateQueries({ queryKey: queryKeys.projects });
      } else {
        void qc.invalidateQueries({ queryKey: queryKeys.globalInbox });
      }
    },
  });
}

export interface ConvertVars {
  inboxId: string;
  /** Where the inbox item lives right now (null = global inbox). */
  sourceProjectId: string | null;
  targetProjectId: string;
  type: "idea" | "prompt" | "card" | "checklist";
  column_id?: string;
  checklist_id?: string;
}

interface ConvertContext {
  previous?: Workspace;
  previousGlobal?: InboxItem[];
}

export function useConvertInboxItem() {
  const qc = useQueryClient();
  return useMutation<ConvertResponse, Error, ConvertVars, ConvertContext>({
    mutationFn: (vars) =>
      api.post<ConvertResponse>(`/api/inbox/${vars.inboxId}/convert`, {
        type: vars.type,
        project_id: vars.targetProjectId,
        ...(vars.column_id ? { column_id: vars.column_id } : {}),
        ...(vars.checklist_id ? { checklist_id: vars.checklist_id } : {}),
      }),
    onMutate: async (vars) => {
      if (vars.sourceProjectId) {
        await qc.cancelQueries({ queryKey: queryKeys.workspace(vars.sourceProjectId) });
        const previous = qc.getQueryData<Workspace>(queryKeys.workspace(vars.sourceProjectId));
        if (previous) {
          qc.setQueryData<Workspace>(
            queryKeys.workspace(vars.sourceProjectId),
            recalc({ ...previous, inbox: previous.inbox.filter((item) => item.id !== vars.inboxId) }),
          );
        }
        return { previous };
      }
      await qc.cancelQueries({ queryKey: queryKeys.globalInbox });
      const previousGlobal = qc.getQueryData<InboxItem[]>(queryKeys.globalInbox);
      qc.setQueryData<InboxItem[]>(queryKeys.globalInbox, (old) => (old ?? []).filter((item) => item.id !== vars.inboxId));
      return { previousGlobal };
    },
    onError: (error, vars, context) => {
      if (vars.sourceProjectId && context?.previous) {
        qc.setQueryData(queryKeys.workspace(vars.sourceProjectId), context.previous);
      }
      if (!vars.sourceProjectId && context?.previousGlobal) {
        qc.setQueryData(queryKeys.globalInbox, context.previousGlobal);
      }
      toast.error(error.message);
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: queryKeys.workspace(vars.targetProjectId) });
      void qc.invalidateQueries({ queryKey: queryKeys.projects });
      if (!vars.sourceProjectId) void qc.invalidateQueries({ queryKey: queryKeys.globalInbox });
    },
  });
}

/* ---------------------------------- Prompts --------------------------------- */

export interface PromptInput {
  title: string;
  body?: string;
  tags?: string[];
  target_tool?: string;
}

export function useCreatePrompt(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PromptInput) => api.post<PromptResponse>(`/api/projects/${projectId}/prompts`, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.workspace(projectId) });
      void qc.invalidateQueries({ queryKey: queryKeys.projects });
    },
    onError: (error) => toast.error(error.message),
  });
}

export function useUpdatePrompt(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string; patch: Partial<PromptInput> }, PromptResponse>(qc, projectId, {
      apply: (ws, vars) => ({
        ...ws,
        prompts: ws.prompts.map((prompt) =>
          prompt.id === vars.id
            ? {
                ...prompt,
                ...(vars.patch.title !== undefined ? { title: vars.patch.title } : {}),
                ...(vars.patch.body !== undefined ? { body: vars.patch.body } : {}),
                ...(vars.patch.tags !== undefined ? { tags: vars.patch.tags } : {}),
                ...(vars.patch.target_tool !== undefined ? { target_tool: vars.patch.target_tool } : {}),
              }
            : prompt,
        ),
      }),
      mutationFn: (vars) => api.patch<PromptResponse>(`/api/prompts/${vars.id}`, vars.patch),
    }),
  );
}

interface VersionContext extends WorkspaceContext {
  tempId: string;
}

export function useCreatePromptVersion(projectId: string) {
  const qc = useQueryClient();
  return useMutation<PromptResponse, Error, { id: string; patch?: Partial<PromptInput> }, VersionContext>({
    mutationFn: ({ id, patch }) => api.post<PromptResponse>(`/api/prompts/${id}/versions`, patch ?? {}),
    onMutate: async (vars) => {
      await qc.cancelQueries({ queryKey: queryKeys.workspace(projectId) });
      const previous = qc.getQueryData<Workspace>(queryKeys.workspace(projectId));
      const tempId = `temp-${uid()}`;
      if (previous) {
        const source = previous.prompts.find((prompt) => prompt.id === vars.id);
        if (source) {
          const rootId = source.parent_prompt_id ?? source.id;
          const versions = previous.prompts.filter((prompt) => prompt.id === rootId || prompt.parent_prompt_id === rootId);
          const nextVersion = Math.max(...versions.map((prompt) => prompt.version), source.version) + 1;
          const now = new Date().toISOString();
          const temp: Prompt = {
            ...source,
            id: tempId,
            parent_prompt_id: rootId,
            version: nextVersion,
            title: vars.patch?.title ?? source.title,
            body: vars.patch?.body ?? source.body,
            tags: vars.patch?.tags ?? source.tags,
            target_tool: vars.patch?.target_tool ?? source.target_tool,
            created_at: now,
            updated_at: now,
          };
          qc.setQueryData<Workspace>(queryKeys.workspace(projectId), {
            ...previous,
            prompts: [temp, ...previous.prompts],
          });
        }
      }
      return { previous, tempId };
    },
    onError: (error, _vars, context) => {
      if (context?.previous) qc.setQueryData(queryKeys.workspace(projectId), context.previous);
      toast.error(error.message);
    },
    onSuccess: (data, _vars, context) => {
      qc.setQueryData<Workspace>(queryKeys.workspace(projectId), (old) =>
        old
          ? { ...old, prompts: old.prompts.map((prompt) => (prompt.id === context?.tempId ? data.prompt : prompt)) }
          : old,
      );
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.workspace(projectId) });
      void qc.invalidateQueries({ queryKey: queryKeys.projects });
    },
  });
}

export function useDeletePrompt(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string }, { ok: boolean }>(qc, projectId, {
      apply: (ws, vars) => {
        const target = ws.prompts.find((prompt) => prompt.id === vars.id);
        const rootId = target ? (target.parent_prompt_id ?? target.id) : vars.id;
        return recalc({
          ...ws,
          prompts: ws.prompts.filter((prompt) => prompt.id !== rootId && prompt.parent_prompt_id !== rootId),
        });
      },
      mutationFn: (vars) => api.del<{ ok: boolean }>(`/api/prompts/${vars.id}`),
      onSuccess: () => toast.success("Prompt deleted"),
      errorMessage: "Could not delete the prompt. Try again.",
    }),
  );
}

/* ----------------------------------- Ideas ---------------------------------- */

export interface IdeaInput {
  title: string;
  description_md?: string;
  priority?: "must" | "nice" | "later";
  effort?: "S" | "M" | "L";
  status?: "open" | "done" | "dropped";
}

export function useCreateIdea(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: IdeaInput) => api.post<IdeaResponse>(`/api/projects/${projectId}/ideas`, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.workspace(projectId) });
      void qc.invalidateQueries({ queryKey: queryKeys.projects });
    },
    onError: (error) => toast.error(error.message),
  });
}

export function useUpdateIdea(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string; patch: Partial<IdeaInput> }, IdeaResponse>(qc, projectId, {
      apply: (ws, vars) => ({
        ...ws,
        ideas: ws.ideas.map((idea) => (idea.id === vars.id ? { ...idea, ...vars.patch } : idea)),
      }),
      mutationFn: (vars) => api.patch<IdeaResponse>(`/api/ideas/${vars.id}`, vars.patch),
    }),
  );
}

export function useToggleIdeaStatus(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ idea: Idea }, IdeaResponse>(qc, projectId, {
      apply: (ws, vars) => {
        const { idea } = vars;
        const nextStatus = idea.status === "done" ? (idea.promoted_card_id ? "promoted" : "open") : "done";
        return recalc({
          ...ws,
          ideas: ws.ideas.map((entry) => (entry.id === idea.id ? { ...entry, status: nextStatus } : entry)),
        });
      },
      mutationFn: ({ idea }) =>
        api.patch<IdeaResponse>(`/api/ideas/${idea.id}`, { status: idea.status === "done" ? "open" : "done" }),
      errorMessage: "Could not update the idea.",
    }),
  );
}

export function usePromoteIdea(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ idea: Idea }, PromoteResponse>(qc, projectId, {
      apply: (ws, vars) => ({
        ...ws,
        ideas: ws.ideas.map((idea) => (idea.id === vars.idea.id ? { ...idea, status: "promoted" } : idea)),
      }),
      mutationFn: ({ idea }) => api.post<PromoteResponse>(`/api/ideas/${idea.id}/promote`, {}),
      onSuccess: (data) => {
        qc.setQueryData<Workspace>(queryKeys.workspace(projectId), (old) => {
          if (!old) return old;
          const hasCard = old.cards.some((card) => card.id === data.card.id);
          return recalc({
            ...old,
            ideas: old.ideas.map((idea) => (idea.id === data.idea.id ? data.idea : idea)),
            cards: hasCard ? old.cards : [...old.cards, data.card],
          });
        });
      },
      errorMessage: "Could not promote that idea.",
    }),
  );
}

export function useDeleteIdea(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string }, { ok: boolean }>(qc, projectId, {
      apply: (ws, vars) => recalc({ ...ws, ideas: ws.ideas.filter((idea) => idea.id !== vars.id) }),
      mutationFn: (vars) => api.del<{ ok: boolean }>(`/api/ideas/${vars.id}`),
      onSuccess: () => toast.success("Idea deleted"),
      errorMessage: "Could not delete the idea.",
    }),
  );
}

/** Shared helper for hooks that only need to refresh the dashboard list. */
export function invalidateProjects(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: queryKeys.projects });
}

export type { ProjectsResponse };
