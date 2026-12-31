import { Eye, PencilLine, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import type { KanbanCard, Workspace } from "../../../shared/types";
import { useCreateCard, useDeleteCard, useUpdateCard } from "../../lib/workspace-mutations";
import { Markdown } from "../Markdown";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Field } from "../ui/field";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { Segmented } from "../ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { TagInput } from "../ui/tag-input";

const NO_MILESTONE = "none";

interface CardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspace: Workspace;
  card: KanbanCard | null;
  defaultColumnId?: string | null;
}

export function CardDialog({ open, onOpenChange, workspace, card, defaultColumnId = null }: CardDialogProps) {
  const projectId = workspace.project.id;
  const createCard = useCreateCard(projectId);
  const updateCard = useUpdateCard(projectId);
  const deleteCard = useDeleteCard(projectId);

  const cardId = card?.id ?? null;
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [columnId, setColumnId] = useState("");
  const [milestoneId, setMilestoneId] = useState(NO_MILESTONE);
  const [tags, setTags] = useState<string[]>([]);
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const columns = [...workspace.columns].sort(
    (a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at),
  );
  const milestones = [...workspace.milestones].sort(
    (a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at),
  );

  useEffect(() => {
    if (!open) {
      setConfirmDelete(false);
      return;
    }
    const fallbackColumn = columns[0]?.id ?? "";
    setTitle(card?.title ?? "");
    setDescription(card?.description_md ?? "");
    setColumnId(card?.column_id ?? defaultColumnId ?? fallbackColumn);
    setMilestoneId(card?.milestone_id ?? NO_MILESTONE);
    setTags(card?.tags ?? []);
    setMode("write");
    setError(null);
    setConfirmDelete(false);
    // Reset the form only when the dialog opens or switches to another card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cardId, defaultColumnId]);

  const editing = Boolean(card);
  const pending = createCard.isPending || updateCard.isPending || deleteCard.isPending;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      setError("Give the card a title.");
      return;
    }
    const payload = {
      title: title.trim(),
      description_md: description,
      column_id: columnId,
      milestone_id: milestoneId === NO_MILESTONE ? null : milestoneId,
      tags,
    };
    try {
      if (card) {
        await updateCard.mutateAsync({ id: card.id, patch: payload });
        toast.success("Card saved");
      } else {
        await createCard.mutateAsync(payload);
        toast.success("Card added");
      }
      onOpenChange(false);
    } catch {
      // hooks show the error toast
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => (!pending ? onOpenChange(next) : undefined)}>
        <DialogContent size="lg" className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit card" : "New card"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Update the card, move it to another column, or attach it to a milestone."
                : "Cards live on the board. Add details now or fill them in later."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-4">
            <Field label="Title" htmlFor="card-title">
              <Input
                id="card-title"
                autoFocus
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  if (error) setError(null);
                }}
                placeholder="Build the settings screen"
                maxLength={160}
              />
              {error ? (
                <p className="text-xs text-destructive" role="alert">
                  {error}
                </p>
              ) : null}
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Column" htmlFor="card-column">
                <Select value={columnId} onValueChange={setColumnId}>
                  <SelectTrigger id="card-column">
                    <SelectValue placeholder="Choose a column" />
                  </SelectTrigger>
                  <SelectContent>
                    {columns.map((column) => (
                      <SelectItem key={column.id} value={column.id}>
                        {column.name}
                        {column.is_done ? " · done" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field label="Milestone" htmlFor="card-milestone">
                <Select value={milestoneId} onValueChange={setMilestoneId}>
                  <SelectTrigger id="card-milestone">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_MILESTONE}>No milestone</SelectItem>
                    {milestones.map((milestone) => (
                      <SelectItem key={milestone.id} value={milestone.id}>
                        {milestone.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field label="Tags" htmlFor="card-tags">
              <TagInput id="card-tags" value={tags} onChange={setTags} placeholder="ui, auth, bug…" />
            </Field>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="card-description" className="text-[13px] font-medium text-foreground/75">
                  Notes
                </label>
                <Segmented
                  size="sm"
                  ariaLabel="Card notes mode"
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: "write", label: "Write", icon: PencilLine },
                    { value: "preview", label: "Preview", icon: Eye },
                  ]}
                />
              </div>
              {mode === "preview" ? (
                <div className="min-h-[160px] max-h-[300px] overflow-y-auto rounded-lg border border-border bg-muted/40 p-3">
                  {description.trim() ? (
                    <Markdown>{description}</Markdown>
                  ) : (
                    <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>
                  )}
                </div>
              ) : (
                <Textarea
                  id="card-description"
                  rows={7}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder={"What needs to happen?\n\n- Acceptance criteria\n- Links or notes"}
                  className="min-h-[160px]"
                />
              )}
              <p className="text-xs leading-relaxed text-muted-foreground">Markdown works here: lists, checkboxes, code, and links.</p>
            </div>

            <DialogFooter className="flex-wrap gap-3 sm:justify-between">
              <div>
                {editing ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => setConfirmDelete(true)}
                    disabled={pending}
                  >
                    <Trash2 aria-hidden="true" />
                    Delete card
                  </Button>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={pending || !columnId}>
                  {createCard.isPending || updateCard.isPending ? "Saving…" : editing ? "Save changes" : "Add card"}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete “${card?.title ?? "this card"}”?`}
        description="This removes the card from the board. If it came from an idea, that idea goes back to Open. This cannot be undone."
        confirmLabel="Delete card"
        onConfirm={async () => {
          if (!card) return;
          await deleteCard.mutateAsync({ id: card.id });
          onOpenChange(false);
        }}
      />
    </>
  );
}
