import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type {
  BoardColumn,
  ChecklistItemNode,
  ChecklistWithItems,
  KanbanCard,
  Workspace,
} from "../../shared/types";
import {
  api,
  uploadResourceFile,
  type CardResponse,
  type ChecklistResponse,
  type ColumnResponse,
  type MilestoneResponse,
  type ResourceResponse,
} from "./api";
import {
  appendToChecklistTree,
  mapChecklistTree,
  moveInChecklistTree,
  optimisticWorkspace,
  recalc,
  removeFromChecklistTree,
  uid,
  type WorkspaceContext,
} from "./optimistic";
import { queryKeys } from "./queries";

/* ----------------------------------- Board ---------------------------------- */

export interface CardPositionUpdate {
  id: string;
  column_id: string;
  position: number;
}

export interface CardInput {
  title: string;
  description_md?: string;
  column_id?: string;
  milestone_id?: string | null;
  tags?: string[];
}

export function useCreateCard(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CardInput) => api.post<CardResponse>(`/api/projects/${projectId}/cards`, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.workspace(projectId) });
      void qc.invalidateQueries({ queryKey: queryKeys.projects });
    },
    onError: (error) => toast.error(error.message),
  });
}

export function useUpdateCard(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string; patch: Partial<CardInput> }, CardResponse>(qc, projectId, {
      apply: (ws, vars) => {
        const existing = ws.cards.find((card) => card.id === vars.id);
        if (!existing) return ws;
        const targetColumn = vars.patch.column_id ?? existing.column_id;
        const maxPosition = Math.max(
          0,
          ...ws.cards.filter((card) => card.column_id === targetColumn && card.id !== vars.id).map((card) => card.position),
        );
        const cards = ws.cards.map((card) =>
          card.id === vars.id
            ? {
                ...card,
                ...(vars.patch.title !== undefined ? { title: vars.patch.title } : {}),
                ...(vars.patch.description_md !== undefined ? { description_md: vars.patch.description_md } : {}),
                ...(vars.patch.tags !== undefined ? { tags: vars.patch.tags } : {}),
                ...(vars.patch.milestone_id !== undefined ? { milestone_id: vars.patch.milestone_id } : {}),
                ...(vars.patch.column_id !== undefined && vars.patch.column_id !== card.column_id
                  ? { column_id: vars.patch.column_id, position: maxPosition + 1 }
                  : {}),
              }
            : card,
        );
        return recalc({ ...ws, cards });
      },
      mutationFn: (vars) => api.patch<CardResponse>(`/api/cards/${vars.id}`, vars.patch),
      errorMessage: "Could not save the card.",
    }),
  );
}

export function useDeleteCard(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string }, { ok: boolean }>(qc, projectId, {
      apply: (ws, vars) =>
        recalc({
          ...ws,
          cards: ws.cards.filter((card) => card.id !== vars.id),
          ideas: ws.ideas.map((idea) =>
            idea.promoted_card_id === vars.id
              ? { ...idea, promoted_card_id: null, status: idea.status === "promoted" ? "open" : idea.status }
              : idea,
          ),
        }),
      mutationFn: (vars) => api.del<{ ok: boolean }>(`/api/cards/${vars.id}`),
      onSuccess: () => toast.success("Card deleted"),
      errorMessage: "Could not delete the card.",
    }),
  );
}

export function useReorderCards(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ updates: CardPositionUpdate[]; nextCards: KanbanCard[] }, { ok: boolean }>(qc, projectId, {
      apply: (ws, vars) => recalc({ ...ws, cards: vars.nextCards }),
      mutationFn: (vars) => api.post<{ ok: boolean }>(`/api/projects/${projectId}/cards/reorder`, { cards: vars.updates }),
      errorMessage: "Could not move that card. The board was put back.",
    }),
  );
}

export function useCreateColumn(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ name: string }, ColumnResponse>(qc, projectId, {
      apply: (ws, vars) => {
        const maxPosition = Math.max(0, ...ws.columns.map((column) => column.position));
        const temp: BoardColumn = {
          id: `temp-${uid()}`,
          project_id: projectId,
          name: vars.name,
          position: maxPosition + 1,
          is_done: false,
          created_at: new Date().toISOString(),
        };
        return recalc({ ...ws, columns: [...ws.columns, temp] });
      },
      mutationFn: (vars) => api.post<ColumnResponse>(`/api/projects/${projectId}/columns`, vars),
    }),
  );
}

export function useUpdateColumn(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string; name?: string; is_done?: boolean }, ColumnResponse>(qc, projectId, {
      apply: (ws, vars) =>
        recalc({
          ...ws,
          columns: ws.columns.map((column) => (column.id === vars.id ? { ...column, ...vars } : column)),
        }),
      mutationFn: (vars) => api.patch<ColumnResponse>(`/api/columns/${vars.id}`, { name: vars.name, is_done: vars.is_done }),
      errorMessage: "Could not update the column.",
    }),
  );
}

export function useMoveColumn(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string; direction: "left" | "right" }, { columns: BoardColumn[] }>(qc, projectId, {
      apply: (ws, vars) => {
        const columns = [...ws.columns].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
        const index = columns.findIndex((column) => column.id === vars.id);
        const target = vars.direction === "left" ? index - 1 : index + 1;
        if (index < 0 || target < 0 || target >= columns.length) return ws;
        [columns[index], columns[target]] = [columns[target], columns[index]];
        return {
          ...ws,
          columns: columns.map((column, position) => ({ ...column, position: position + 1 })),
        };
      },
      mutationFn: (vars) => api.post<{ columns: BoardColumn[] }>(`/api/columns/${vars.id}/move`, { direction: vars.direction }),
    }),
  );
}

export function useDeleteColumn(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ column: BoardColumn }, { ok: boolean; moved_to: string }>(qc, projectId, {
      apply: (ws, vars) => {
        const columns = [...ws.columns].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
        if (columns.length <= 1) return ws;
        const index = columns.findIndex((column) => column.id === vars.column.id);
        if (index < 0) return ws;
        const neighbor = columns[index - 1] ?? columns[index + 1];
        const maxPosition = Math.max(
          0,
          ...ws.cards.filter((card) => card.column_id === neighbor.id).map((card) => card.position),
        );
        const movingIds = ws.cards
          .filter((card) => card.column_id === vars.column.id)
          .sort((a, b) => a.position - b.position)
          .map((card) => card.id);
        const cards = ws.cards.map((card) => {
          if (card.column_id !== vars.column.id) return card;
          return { ...card, column_id: neighbor.id, position: maxPosition + movingIds.indexOf(card.id) + 1 };
        });
        return recalc({ ...ws, columns: columns.filter((column) => column.id !== vars.column.id), cards });
      },
      mutationFn: (vars) => api.del<{ ok: boolean; moved_to: string }>(`/api/columns/${vars.column.id}`),
      onSuccess: () => toast.success("Column deleted"),
      errorMessage: "Could not delete the column.",
    }),
  );
}

/* --------------------------------- Milestones ------------------------------- */

export interface MilestoneInput {
  title: string;
  description?: string;
  start_date?: string | null;
  target_date?: string | null;
}

export function useCreateMilestone(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<MilestoneInput, MilestoneResponse>(qc, projectId, {
      apply: (ws, vars) => {
        const maxOrder = Math.max(0, ...ws.milestones.map((milestone) => milestone.sort_order));
        const now = new Date().toISOString();
        return recalc({
          ...ws,
          milestones: [
            ...ws.milestones,
            {
              id: `temp-${uid()}`,
              project_id: projectId,
              title: vars.title,
              description: vars.description ?? "",
              start_date: vars.start_date || null,
              target_date: vars.target_date || null,
              sort_order: maxOrder + 1,
              created_at: now,
              updated_at: now,
            },
          ],
        });
      },
      mutationFn: (vars) => api.post<MilestoneResponse>(`/api/projects/${projectId}/milestones`, vars),
      onSuccess: (data) => {
        qc.setQueryData<Workspace>(queryKeys.workspace(projectId), (old) =>
          old
            ? {
                ...old,
                milestones: old.milestones.map((milestone) =>
                  milestone.id.startsWith("temp-") && milestone.title === data.milestone.title ? data.milestone : milestone,
                ),
              }
            : old,
        );
      },
      errorMessage: "Could not add the milestone.",
    }),
  );
}

export function useUpdateMilestone(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string; patch: Partial<MilestoneInput> }, MilestoneResponse>(qc, projectId, {
      apply: (ws, vars) => ({
        ...ws,
        milestones: ws.milestones.map((milestone) =>
          milestone.id === vars.id
            ? {
                ...milestone,
                ...(vars.patch.title !== undefined ? { title: vars.patch.title } : {}),
                ...(vars.patch.description !== undefined ? { description: vars.patch.description } : {}),
                ...(vars.patch.start_date !== undefined ? { start_date: vars.patch.start_date || null } : {}),
                ...(vars.patch.target_date !== undefined ? { target_date: vars.patch.target_date || null } : {}),
              }
            : milestone,
        ),
      }),
      mutationFn: (vars) => api.patch<MilestoneResponse>(`/api/milestones/${vars.id}`, vars.patch),
      errorMessage: "Could not save the milestone.",
    }),
  );
}

export function useDeleteMilestone(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string }, { ok: boolean }>(qc, projectId, {
      apply: (ws, vars) => ({
        ...ws,
        milestones: ws.milestones.filter((milestone) => milestone.id !== vars.id),
        cards: ws.cards.map((card) => (card.milestone_id === vars.id ? { ...card, milestone_id: null } : card)),
      }),
      mutationFn: (vars) => api.del<{ ok: boolean }>(`/api/milestones/${vars.id}`),
      onSuccess: () => toast.success("Milestone deleted"),
      errorMessage: "Could not delete the milestone.",
    }),
  );
}

export function useReorderMilestones(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ ids: string[] }, { ok: boolean }>(qc, projectId, {
      apply: (ws, vars) => {
        const order = new Map(vars.ids.map((id, index) => [id, index + 1]));
        return {
          ...ws,
          milestones: ws.milestones
            .map((milestone) => ({ ...milestone, sort_order: order.get(milestone.id) ?? milestone.sort_order }))
            .sort((a, b) => a.sort_order - b.sort_order),
        };
      },
      mutationFn: (vars) => api.put<{ ok: boolean }>(`/api/projects/${projectId}/milestones/order`, vars),
      errorMessage: "Could not reorder milestones.",
    }),
  );
}

/* --------------------------------- Checklists ------------------------------- */

export function useCreateChecklist(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ title: string }, ChecklistResponse>(qc, projectId, {
      apply: (ws, vars) => {
        const maxPosition = Math.max(0, ...ws.checklists.map((checklist) => checklist.position));
        const now = new Date().toISOString();
        const temp: ChecklistWithItems = {
          id: `temp-${uid()}`,
          project_id: projectId,
          title: vars.title,
          position: maxPosition + 1,
          created_at: now,
          updated_at: now,
          items: [],
        };
        return recalc({ ...ws, checklists: [...ws.checklists, temp] });
      },
      mutationFn: (vars) => api.post<ChecklistResponse>(`/api/projects/${projectId}/checklists`, vars),
      onSuccess: (data) => {
        qc.setQueryData<Workspace>(queryKeys.workspace(projectId), (old) =>
          old
            ? {
                ...old,
                checklists: old.checklists.map((checklist) =>
                  checklist.id.startsWith("temp-") && checklist.title === data.checklist.title ? data.checklist : checklist,
                ),
              }
            : old,
        );
      },
      errorMessage: "Could not add the checklist.",
    }),
  );
}

export function useUpdateChecklist(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string; title: string }, { checklist: unknown }>(qc, projectId, {
      apply: (ws, vars) => ({
        ...ws,
        checklists: ws.checklists.map((checklist) =>
          checklist.id === vars.id ? { ...checklist, title: vars.title } : checklist,
        ),
      }),
      mutationFn: (vars) => api.patch<{ checklist: unknown }>(`/api/checklists/${vars.id}`, { title: vars.title }),
      errorMessage: "Could not rename the checklist.",
    }),
  );
}

export function useDeleteChecklist(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string }, { ok: boolean }>(qc, projectId, {
      apply: (ws, vars) => recalc({ ...ws, checklists: ws.checklists.filter((checklist) => checklist.id !== vars.id) }),
      mutationFn: (vars) => api.del<{ ok: boolean }>(`/api/checklists/${vars.id}`),
      onSuccess: () => toast.success("Checklist deleted"),
      errorMessage: "Could not delete the checklist.",
    }),
  );
}

interface ChecklistItemContext extends WorkspaceContext {
  tempId: string;
}

export function useCreateChecklistItem(projectId: string) {
  const qc = useQueryClient();
  return useMutation<
    { item: ChecklistItemNode },
    Error,
    { checklist_id: string; label: string; parent_id?: string | null },
    ChecklistItemContext
  >({
    mutationFn: (vars) => api.post<{ item: ChecklistItemNode }>(`/api/checklists/${vars.checklist_id}/items`, vars),
    onMutate: async (vars) => {
      await qc.cancelQueries({ queryKey: queryKeys.workspace(projectId) });
      const previous = qc.getQueryData<Workspace>(queryKeys.workspace(projectId));
      const tempId = `temp-${uid()}`;
      if (previous) {
        const now = new Date().toISOString();
        const temp: ChecklistItemNode = {
          id: tempId,
          checklist_id: vars.checklist_id,
          parent_id: vars.parent_id ?? null,
          label: vars.label,
          is_done: false,
          sort_order: Date.now(),
          created_at: now,
          updated_at: now,
          children: [],
        };
        qc.setQueryData<Workspace>(
          queryKeys.workspace(projectId),
          recalc({
            ...previous,
            checklists: previous.checklists.map((checklist) =>
              checklist.id === vars.checklist_id
                ? { ...checklist, items: appendToChecklistTree(checklist.items, vars.parent_id ?? null, temp) }
                : checklist,
            ),
          }),
        );
      }
      return { previous, tempId };
    },
    onError: (error, _vars, context) => {
      if (context?.previous) qc.setQueryData(queryKeys.workspace(projectId), context.previous);
      toast.error(error.message);
    },
    onSuccess: (data, vars, context) => {
      qc.setQueryData<Workspace>(queryKeys.workspace(projectId), (old) => {
        if (!old) return old;
        const replace = (nodes: ChecklistItemNode[]): ChecklistItemNode[] =>
          nodes.map((node) =>
            node.id === context?.tempId
              ? { ...data.item, children: node.children }
              : { ...node, children: replace(node.children) },
          );
        return recalc({
          ...old,
          checklists: old.checklists.map((checklist) =>
            checklist.id === vars.checklist_id ? { ...checklist, items: replace(checklist.items) } : checklist,
          ),
        });
      });
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.workspace(projectId) });
      void qc.invalidateQueries({ queryKey: queryKeys.projects });
    },
  });
}

export function useUpdateChecklistItem(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string; label?: string; is_done?: boolean }, { item: unknown }>(qc, projectId, {
      apply: (ws, vars) =>
        recalc({
          ...ws,
          checklists: ws.checklists.map((checklist) => ({
            ...checklist,
            items: mapChecklistTree(checklist.items, vars.id, (item) => ({
              ...item,
              ...(vars.label !== undefined ? { label: vars.label } : {}),
              ...(vars.is_done !== undefined ? { is_done: vars.is_done } : {}),
            })),
          })),
        }),
      mutationFn: (vars) => api.patch<{ item: unknown }>(`/api/checklist-items/${vars.id}`, { label: vars.label, is_done: vars.is_done }),
      errorMessage: "Could not update the task.",
    }),
  );
}

export function useDeleteChecklistItem(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string }, { ok: boolean }>(qc, projectId, {
      apply: (ws, vars) =>
        recalc({
          ...ws,
          checklists: ws.checklists.map((checklist) => ({
            ...checklist,
            items: removeFromChecklistTree(checklist.items, vars.id),
          })),
        }),
      mutationFn: (vars) => api.del<{ ok: boolean }>(`/api/checklist-items/${vars.id}`),
      errorMessage: "Could not delete the task.",
    }),
  );
}

export function useMoveChecklistItem(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string; direction: "up" | "down" }, { ok: boolean }>(qc, projectId, {
      apply: (ws, vars) => ({
        ...ws,
        checklists: ws.checklists.map((checklist) => ({
          ...checklist,
          items: moveInChecklistTree(checklist.items, vars.id, vars.direction === "up" ? -1 : 1),
        })),
      }),
      mutationFn: (vars) => api.post<{ ok: boolean }>(`/api/checklist-items/${vars.id}/move`, { direction: vars.direction }),
      errorMessage: "Could not reorder the task.",
    }),
  );
}

/* --------------------------------- Resources -------------------------------- */

export function useUploadResource(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => uploadResourceFile(projectId, file),
    onSuccess: (resource) => {
      qc.setQueryData<Workspace>(queryKeys.workspace(projectId), (old) =>
        old ? recalc({ ...old, resources: [resource, ...old.resources.filter((entry) => entry.id !== resource.id)] }) : old,
      );
      void qc.invalidateQueries({ queryKey: queryKeys.workspace(projectId) });
      void qc.invalidateQueries({ queryKey: queryKeys.projects });
    },
    onError: (error) => toast.error(error.message),
  });
}

export function useAddLink(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { title?: string; url: string }) =>
      api.post<ResourceResponse>(`/api/projects/${projectId}/resources/link`, input),
    onSuccess: (data) => {
      qc.setQueryData<Workspace>(queryKeys.workspace(projectId), (old) =>
        old ? recalc({ ...old, resources: [data.resource, ...old.resources] }) : old,
      );
      void qc.invalidateQueries({ queryKey: queryKeys.workspace(projectId) });
      void qc.invalidateQueries({ queryKey: queryKeys.projects });
    },
    onError: (error) => toast.error(error.message),
  });
}

export function useUpdateResource(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string; patch: { title?: string; url?: string } }, ResourceResponse>(qc, projectId, {
      apply: (ws, vars) => ({
        ...ws,
        resources: ws.resources.map((resource) =>
          resource.id === vars.id
            ? {
                ...resource,
                ...(vars.patch.title !== undefined ? { title: vars.patch.title } : {}),
                ...(vars.patch.url !== undefined ? { url_or_path: vars.patch.url } : {}),
              }
            : resource,
        ),
      }),
      mutationFn: (vars) => api.patch<ResourceResponse>(`/api/resources/${vars.id}`, vars.patch),
      errorMessage: "Could not update the resource.",
    }),
  );
}

export function useDeleteResource(projectId: string) {
  const qc = useQueryClient();
  return useMutation(
    optimisticWorkspace<{ id: string }, { ok: boolean }>(qc, projectId, {
      apply: (ws, vars) => recalc({ ...ws, resources: ws.resources.filter((resource) => resource.id !== vars.id) }),
      mutationFn: (vars) => api.del<{ ok: boolean }>(`/api/resources/${vars.id}`),
      onSuccess: () => toast.success("Removed from files"),
      errorMessage: "Could not remove the resource.",
    }),
  );
}
