import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  ListChecks,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useState, type FormEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import type { ChecklistItemNode, ChecklistWithItems } from "../../../shared/types";
import { NameDialog } from "../../components/project/NameDialog";
import { Button } from "../../components/ui/button";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import { EmptyState } from "../../components/ui/empty-state";
import { Progress } from "../../components/ui/progress";
import { SimpleTooltip } from "../../components/ui/tooltip";
import {
  useCreateChecklist,
  useCreateChecklistItem,
  useDeleteChecklist,
  useDeleteChecklistItem,
  useMoveChecklistItem,
  useUpdateChecklist,
  useUpdateChecklistItem,
} from "../../lib/workspace-mutations";
import { cn } from "../../lib/utils";
import { useProjectWorkspace } from "./useProjectWorkspace";

interface TreeStats {
  total: number;
  done: number;
}

function treeStats(nodes: ChecklistItemNode[]): TreeStats {
  return nodes.reduce<TreeStats>(
    (acc, node) => {
      const child = treeStats(node.children);
      return { total: acc.total + 1 + child.total, done: acc.done + (node.is_done ? 1 : 0) + child.done };
    },
    { total: 0, done: 0 },
  );
}

const iconButton = "size-6 text-muted-foreground hover:bg-muted hover:text-foreground";

export function ChecklistsTab() {
  const ws = useProjectWorkspace();
  const projectId = ws.project.id;
  const createChecklist = useCreateChecklist(projectId);
  const renameChecklist = useUpdateChecklist(projectId);
  const deleteChecklist = useDeleteChecklist(projectId);
  const deleteItem = useDeleteChecklistItem(projectId);

  const [createOpen, setCreateOpen] = useState(false);
  const [renaming, setRenaming] = useState<ChecklistWithItems | null>(null);
  const [deletingChecklist, setDeletingChecklist] = useState<ChecklistWithItems | null>(null);
  const [deletingItem, setDeletingItem] = useState<{ item: ChecklistItemNode; checklistTitle: string } | null>(null);

  const totals = ws.checklists.reduce(
    (acc, checklist) => {
      const stats = treeStats(checklist.items);
      return { total: acc.total + stats.total, done: acc.done + stats.done };
    },
    { total: 0, done: 0 },
  );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-foreground/75">
          {ws.checklists.length === 0 ? (
            "No checklists yet"
          ) : (
            <>
              <span className="font-medium text-foreground">
                {totals.done} of {totals.total}
              </span>{" "}
              tasks done across {ws.checklists.length} {ws.checklists.length === 1 ? "checklist" : "checklists"}
            </>
          )}
        </p>
        <Button variant="primary" onClick={() => setCreateOpen(true)}>
          <Plus aria-hidden="true" />
          New checklist
        </Button>
      </div>

      {ws.checklists.length === 0 ? (
        <div className="mt-5">
          <EmptyState
            icon={ListChecks}
            title="Break the work into small steps"
            description="Use checklists for launch steps, QA passes, or setup tasks. Nest items one level deep, reorder them, and watch the count update as you tick things off."
            action={
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                <Plus aria-hidden="true" />
                New checklist
              </Button>
            }
          />
        </div>
      ) : (
        <div className="mt-5 grid items-start gap-5 xl:grid-cols-2">
          {ws.checklists.map((checklist) => {
            const stats = treeStats(checklist.items);
            const percent = stats.total === 0 ? 0 : Math.round((stats.done / stats.total) * 100);
            return (
              <section
                key={checklist.id}
                aria-label={checklist.title}
                className="rounded-xl border border-border bg-card"
              >
                <div className="flex items-start justify-between gap-2 px-4 pb-3 pt-4">
                  <div className="min-w-0">
                    <h3 className="break-words font-display text-[17px] font-semibold leading-snug tracking-[-0.015em] text-foreground">
                      {checklist.title}
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {stats.total === 0 ? "No tasks yet" : `${stats.done} of ${stats.total} done`}
                    </p>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="iconSm" aria-label={`Actions for ${checklist.title}`}>
                        <MoreHorizontal aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setRenaming(checklist)}>
                        <Pencil aria-hidden="true" />
                        Rename checklist
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="danger" onSelect={() => setDeletingChecklist(checklist)}>
                        <Trash2 aria-hidden="true" />
                        Delete checklist
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                <div className="px-4">
                  <Progress value={percent} className="h-1.5" label={`${checklist.title} progress`} />
                </div>

                <div className="p-3">
                  {checklist.items.length === 0 ? (
                    <p className="px-1.5 py-2 text-[13px] text-muted-foreground">
                      No tasks yet. Add the first one below.
                    </p>
                  ) : (
                    <ul>
                      {checklist.items.map((item, index) => (
                        <ItemRow
                          key={item.id}
                          item={item}
                          depth={0}
                          projectId={projectId}
                          isFirst={index === 0}
                          isLast={index === checklist.items.length - 1}
                          onRequestDelete={(node) => setDeletingItem({ item: node, checklistTitle: checklist.title })}
                        />
                      ))}
                    </ul>
                  )}
                  <AddTaskComposer checklistId={checklist.id} projectId={projectId} />
                </div>
              </section>
            );
          })}
        </div>
      )}

      <NameDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="New checklist"
        description="Group related tasks: launch steps, QA passes, or a setup routine."
        label="Checklist name"
        placeholder="Launch checklist"
        submitLabel="Add checklist"
        maxLength={100}
        onSubmit={async (title) => {
          await createChecklist.mutateAsync({ title });
          toast.success("Checklist added");
        }}
      />

      <NameDialog
        open={Boolean(renaming)}
        onOpenChange={(open) => {
          if (!open) setRenaming(null);
        }}
        title="Rename checklist"
        label="Checklist name"
        initialValue={renaming?.title ?? ""}
        submitLabel="Save name"
        maxLength={100}
        onSubmit={async (title) => {
          if (!renaming) return;
          await renameChecklist.mutateAsync({ id: renaming.id, title });
          toast.success("Checklist renamed");
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingChecklist)}
        onOpenChange={(open) => {
          if (!open) setDeletingChecklist(null);
        }}
        title={`Delete “${deletingChecklist?.title ?? "checklist"}”?`}
        description="Every task in this checklist is removed too. This cannot be undone."
        confirmLabel="Delete checklist"
        onConfirm={async () => {
          if (!deletingChecklist) return;
          await deleteChecklist.mutateAsync({ id: deletingChecklist.id });
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingItem)}
        onOpenChange={(open) => {
          if (!open) setDeletingItem(null);
        }}
        title="Delete this task?"
        description={
          deletingItem && deletingItem.item.children.length > 0
            ? `“${deletingItem.item.label}” and its ${deletingItem.item.children.length} sub-${deletingItem.item.children.length === 1 ? "task" : "tasks"} will be removed.`
            : deletingItem
              ? `“${deletingItem.item.label}” will be removed from ${deletingItem.checklistTitle}.`
              : ""
        }
        confirmLabel="Delete task"
        onConfirm={async () => {
          if (!deletingItem) return;
          await deleteItem.mutateAsync({ id: deletingItem.item.id });
        }}
      />
    </div>
  );
}

function ItemRow({
  item,
  depth,
  projectId,
  isFirst,
  isLast,
  onRequestDelete,
}: {
  item: ChecklistItemNode;
  depth: number;
  projectId: string;
  isFirst: boolean;
  isLast: boolean;
  onRequestDelete: (item: ChecklistItemNode) => void;
}) {
  const updateItem = useUpdateChecklistItem(projectId);
  const moveItem = useMoveChecklistItem(projectId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.label);
  const [collapsed, setCollapsed] = useState(false);
  const [addingChild, setAddingChild] = useState(false);

  const hasChildren = depth === 0 && item.children.length > 0;
  const canHaveChildren = depth === 0;
  const childStats = hasChildren ? treeStats(item.children) : null;

  const startEdit = () => {
    setDraft(item.label);
    setEditing(true);
  };

  const commitEdit = () => {
    const next = draft.trim();
    setEditing(false);
    if (!next) {
      setDraft(item.label);
      return;
    }
    if (next === item.label) return;
    updateItem.mutate({ id: item.id, label: next });
  };

  const onEditorKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commitEdit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setDraft(item.label);
      setEditing(false);
    }
  };

  return (
    <li>
      <div className="group flex items-start gap-2 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-muted/60">
        {canHaveChildren && hasChildren ? (
          <button
            type="button"
            onClick={() => setCollapsed((current) => !current)}
            aria-expanded={!collapsed}
            aria-label={collapsed ? `Show sub-tasks for ${item.label}` : `Hide sub-tasks for ${item.label}`}
            className="mt-0.5 inline-flex size-[18px] shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {collapsed ? (
              <ChevronRight className="size-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-3.5" aria-hidden="true" />
            )}
          </button>
        ) : null}

        <button
          type="button"
          role="checkbox"
          aria-checked={item.is_done}
          aria-label={`${item.is_done ? "Mark as not done" : "Mark as done"}: ${item.label}`}
          onClick={() => updateItem.mutate({ id: item.id, is_done: !item.is_done })}
          className={cn(
            "mt-px inline-flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            item.is_done
              ? "border-primary bg-primary text-primary-foreground"
              : "border-input bg-card hover:border-ring",
          )}
        >
          {item.is_done ? <Check className="size-3" strokeWidth={3} aria-hidden="true" /> : null}
        </button>

        <div className="min-w-0 flex-1 pt-px">
          {editing ? (
            <input
              autoFocus
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commitEdit}
              onKeyDown={onEditorKeyDown}
              aria-label="Task label"
              maxLength={200}
              className="w-full rounded-md border border-primary bg-card px-1.5 py-0.5 text-sm text-foreground outline-none ring-2 ring-ring/25"
            />
          ) : (
            <button
              type="button"
              onClick={startEdit}
              title="Click to edit"
              className={cn(
                "block w-full break-words rounded-sm text-left text-sm leading-snug transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                item.is_done ? "text-muted-foreground line-through decoration-muted-foreground/60" : "text-foreground",
              )}
            >
              {item.label}
            </button>
          )}
          {hasChildren && childStats ? (
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {childStats.done}/{childStats.total} sub-{childStats.total === 1 ? "task" : "tasks"} done
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
          {canHaveChildren ? (
            <SimpleTooltip label="Add sub-task">
              <Button
                variant="ghost"
                size="iconSm"
                aria-label={`Add sub-task under ${item.label}`}
                className={iconButton}
                onClick={() => {
                  setCollapsed(false);
                  setAddingChild(true);
                }}
              >
                <Plus aria-hidden="true" />
              </Button>
            </SimpleTooltip>
          ) : null}
          <SimpleTooltip label="Move up">
            <Button
              variant="ghost"
              size="iconSm"
              aria-label="Move task up"
              className={iconButton}
              disabled={isFirst}
              onClick={() => moveItem.mutate({ id: item.id, direction: "up" })}
            >
              <ArrowUp aria-hidden="true" />
            </Button>
          </SimpleTooltip>
          <SimpleTooltip label="Move down">
            <Button
              variant="ghost"
              size="iconSm"
              aria-label="Move task down"
              className={iconButton}
              disabled={isLast}
              onClick={() => moveItem.mutate({ id: item.id, direction: "down" })}
            >
              <ArrowDown aria-hidden="true" />
            </Button>
          </SimpleTooltip>
          <SimpleTooltip label="Delete task">
            <Button
              variant="ghost"
              size="iconSm"
              aria-label={`Delete ${item.label}`}
              className={cn(iconButton, "hover:bg-destructive/10 hover:text-destructive")}
              onClick={() => onRequestDelete(item)}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </SimpleTooltip>
        </div>
      </div>

      {addingChild ? (
        <div className="ml-[26px] mt-0.5 border-l border-border pl-2.5">
          <ChildComposer
            checklistId={item.checklist_id}
            parentId={item.id}
            projectId={projectId}
            onClose={() => setAddingChild(false)}
          />
        </div>
      ) : null}

      {hasChildren && !collapsed ? (
        <ul className="ml-[17px] mt-0.5 space-y-0.5 border-l border-border pl-2.5">
          {item.children.map((child, index) => (
            <ItemRow
              key={child.id}
              item={child}
              depth={1}
              projectId={projectId}
              isFirst={index === 0}
              isLast={index === item.children.length - 1}
              onRequestDelete={onRequestDelete}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function AddTaskComposer({ checklistId, projectId }: { checklistId: string; projectId: string }) {
  const createItem = useCreateChecklistItem(projectId);
  const [label, setLabel] = useState("");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = label.trim();
    if (!text) return;
    setLabel("");
    createItem.mutate({ checklist_id: checklistId, label: text });
  };

  return (
    <form
      onSubmit={submit}
      className="mt-2 flex items-center gap-2 rounded-lg border border-dashed border-input/80 px-2.5 transition-colors focus-within:border-ring focus-within:bg-muted/40"
    >
      <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <input
        value={label}
        onChange={(event) => setLabel(event.target.value)}
        placeholder="Add a task and press Enter"
        aria-label="Add a task"
        maxLength={200}
        className="h-9 w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
      />
    </form>
  );
}

function ChildComposer({
  checklistId,
  parentId,
  projectId,
  onClose,
}: {
  checklistId: string;
  parentId: string;
  projectId: string;
  onClose: () => void;
}) {
  const createItem = useCreateChecklistItem(projectId);
  const [label, setLabel] = useState("");

  const submit = () => {
    const text = label.trim();
    if (!text) {
      onClose();
      return;
    }
    setLabel("");
    createItem.mutate({ checklist_id: checklistId, parent_id: parentId, label: text });
  };

  return (
    <div className="flex items-center gap-2 px-1.5 py-1">
      <span className="inline-flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border border-dashed border-input">
        <Plus className="size-3 text-muted-foreground" aria-hidden="true" />
      </span>
      <input
        autoFocus
        value={label}
        onChange={(event) => setLabel(event.target.value)}
        onBlur={submit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
          } else if (event.key === "Escape") {
            event.preventDefault();
            setLabel("");
            onClose();
          }
        }}
        placeholder="Sub-task, press Enter to add"
        aria-label="New sub-task"
        maxLength={200}
        className="w-full rounded-md border border-border bg-card px-2 py-1 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/25"
      />
    </div>
  );
}
