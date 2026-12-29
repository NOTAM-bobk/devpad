import type { QueryClient, UseMutationOptions } from "@tanstack/react-query";
import { toast } from "sonner";
import type { ChecklistItemNode, Workspace } from "../../shared/types";
import { queryKeys } from "./queries";

export interface WorkspaceContext {
  previous?: Workspace;
}

export const uid = (): string => crypto.randomUUID();

/** Recalculate counts and progress from workspace arrays (after an optimistic edit). */
export function recalc(ws: Workspace): Workspace {
  const doneColumns = new Set(ws.columns.filter((column) => column.is_done).map((column) => column.id));
  const cardsDone = ws.cards.filter((card) => doneColumns.has(card.column_id)).length;
  const countTree = (nodes: ChecklistItemNode[]): { total: number; done: number } =>
    nodes.reduce(
      (acc, node) => {
        const child = countTree(node.children);
        return { total: acc.total + 1 + child.total, done: acc.done + (node.is_done ? 1 : 0) + child.done };
      },
      { total: 0, done: 0 },
    );
  let totalTasks = 0;
  let doneTasks = 0;
  for (const checklist of ws.checklists) {
    const stats = countTree(checklist.items);
    totalTasks += stats.total;
    doneTasks += stats.done;
  }
  const counts = {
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

interface OptimisticOptions<TArgs, TResult> {
  apply?: (ws: Workspace, args: TArgs) => Workspace;
  mutationFn: (args: TArgs) => Promise<TResult>;
  onSuccess?: (result: TResult, args: TArgs) => void;
  errorMessage?: string;
}

/**
 * Build React Query mutation options that apply an optimistic workspace update,
 * roll it back on error, and refresh the workspace + dashboard when settled.
 */
export function optimisticWorkspace<TArgs, TResult>(
  qc: QueryClient,
  projectId: string,
  options: OptimisticOptions<TArgs, TResult>,
): UseMutationOptions<TResult, Error, TArgs, WorkspaceContext> {
  return {
    mutationFn: options.mutationFn,
    onMutate: async (args: TArgs) => {
      await qc.cancelQueries({ queryKey: queryKeys.workspace(projectId) });
      const previous = qc.getQueryData<Workspace>(queryKeys.workspace(projectId));
      if (previous && options.apply) {
        qc.setQueryData<Workspace>(queryKeys.workspace(projectId), options.apply(previous, args));
      }
      return { previous };
    },
    onError: (error, _args, context) => {
      if (context?.previous) qc.setQueryData<Workspace>(queryKeys.workspace(projectId), context.previous);
      toast.error(error.message || options.errorMessage || "Something went wrong. Try again.");
    },
    onSuccess: (result, args) => {
      options.onSuccess?.(result, args);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.workspace(projectId) });
      void qc.invalidateQueries({ queryKey: queryKeys.projects });
    },
  };
}

/* --------------------------- Checklist tree helpers -------------------------- */

export function mapChecklistTree(
  nodes: ChecklistItemNode[],
  itemId: string,
  updater: (item: ChecklistItemNode) => ChecklistItemNode,
): ChecklistItemNode[] {
  return nodes.map((node) => {
    if (node.id === itemId) return updater(node);
    if (node.children.length === 0) return node;
    return { ...node, children: mapChecklistTree(node.children, itemId, updater) };
  });
}

export function removeFromChecklistTree(nodes: ChecklistItemNode[], itemId: string): ChecklistItemNode[] {
  return nodes
    .filter((node) => node.id !== itemId)
    .map((node) => (node.children.length > 0 ? { ...node, children: removeFromChecklistTree(node.children, itemId) } : node));
}

export function appendToChecklistTree(
  nodes: ChecklistItemNode[],
  parentId: string | null,
  child: ChecklistItemNode,
): ChecklistItemNode[] {
  if (!parentId) return [...nodes, child];
  return nodes.map((node) => {
    if (node.id === parentId) return { ...node, children: [...node.children, child] };
    if (node.children.length === 0) return node;
    return { ...node, children: appendToChecklistTree(node.children, parentId, child) };
  });
}

/** Swap a checklist item with its previous/next sibling. */
export function moveInChecklistTree(nodes: ChecklistItemNode[], itemId: string, offset: number): ChecklistItemNode[] {
  const index = nodes.findIndex((node) => node.id === itemId);
  if (index >= 0) {
    const target = index + offset;
    if (target < 0 || target >= nodes.length) return nodes;
    const next = [...nodes];
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  }
  return nodes.map((node) =>
    node.children.length > 0 ? { ...node, children: moveInChecklistTree(node.children, itemId, offset) } : node,
  );
}
