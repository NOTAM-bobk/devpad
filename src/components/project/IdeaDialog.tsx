import { ArrowUpRight, SquareKanban, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  EFFORTS,
  EFFORT_LABELS,
  IDEA_STATUS_LABELS,
  PRIORITIES,
  PRIORITY_LABELS,
  type Effort,
  type Idea,
  type IdeaStatus,
  type Priority,
  type Workspace,
} from "../../../shared/types";
import { useCreateIdea, useDeleteIdea, usePromoteIdea, useUpdateIdea } from "../../lib/mutations";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Field } from "../ui/field";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { Segmented } from "../ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";

type EditableIdeaStatus = Exclude<IdeaStatus, "promoted">;

const EDITABLE_STATUSES: EditableIdeaStatus[] = ["open", "done", "dropped"];

interface IdeaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspace: Workspace;
  idea: Idea | null;
}

export function IdeaDialog({ open, onOpenChange, workspace, idea }: IdeaDialogProps) {
  const projectId = workspace.project.id;
  const navigate = useNavigate();
  const createIdea = useCreateIdea(projectId);
  const updateIdea = useUpdateIdea(projectId);
  const deleteIdea = useDeleteIdea(projectId);
  const promoteIdea = usePromoteIdea(projectId);

  const ideaId = idea?.id ?? null;
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<Priority>("nice");
  const [effort, setEffort] = useState<Effort>("M");
  const [status, setStatus] = useState<EditableIdeaStatus>("open");
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) {
      setConfirmDelete(false);
      return;
    }
    setTitle(idea?.title ?? "");
    setDescription(idea?.description_md ?? "");
    setPriority(idea?.priority ?? "nice");
    setEffort(idea?.effort ?? "M");
    setStatus(idea && idea.status !== "promoted" ? idea.status : "open");
    setError(null);
    // Reset the form only when the dialog opens or switches to another idea.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ideaId]);

  const editing = Boolean(idea);
  const linkedCard = idea?.promoted_card_id
    ? workspace.cards.find((card) => card.id === idea.promoted_card_id) ?? null
    : null;
  const linkedColumn = linkedCard ? workspace.columns.find((column) => column.id === linkedCard.column_id) : undefined;
  const promoted = idea?.status === "promoted" || Boolean(linkedCard);
  const pending =
    createIdea.isPending || updateIdea.isPending || deleteIdea.isPending || promoteIdea.isPending;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      setError("Give the idea a title.");
      return;
    }
    try {
      if (idea) {
        const data = await updateIdea.mutateAsync({
          id: idea.id,
          patch: {
            title: title.trim(),
            description_md: description,
            priority,
            effort,
            ...(idea.status !== "promoted" ? { status } : {}),
          },
        });
        onOpenChange(false);
        toast.success(
          data.idea.status === "done" ? "Idea marked as done" : data.idea.status === "dropped" ? "Idea dropped" : "Idea saved",
        );
      } else {
        await createIdea.mutateAsync({
          title: title.trim(),
          description_md: description,
          priority,
          effort,
        });
        toast.success("Idea added");
        onOpenChange(false);
      }
    } catch {
      // hooks show the error toast
    }
  };

  const handlePromote = async () => {
    if (!idea || promoteIdea.isPending) return;
    try {
      const data = await promoteIdea.mutateAsync({ idea });
      toast.success(`Promoted to ${data.column_name}`, {
        description: `“${data.card?.title ?? idea.title}” is now on the board.`,
      });
      onOpenChange(false);
      navigate(`/projects/${projectId}/roadmap${data.card ? `?card=${data.card.id}` : ""}`);
    } catch {
      // hook shows the error toast
    }
  };

  const openLinkedCard = () => {
    if (!linkedCard) return;
    onOpenChange(false);
    navigate(`/projects/${projectId}/roadmap?card=${linkedCard.id}`);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => (!pending ? onOpenChange(next) : undefined)}>
        <DialogContent size="lg" className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit feature idea" : "New feature idea"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Refine the scope, priority, and effort. When it is ready, promote it to the board."
                : "Capture what could be next. Rate how badly you want it and how big the job is."}
            </DialogDescription>
          </DialogHeader>

          {idea && promoted ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-info-soft/60 px-3.5 py-2.5">
              <div className="flex min-w-0 items-start gap-2.5">
                <SquareKanban className="mt-0.5 size-4 shrink-0 text-info" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground">On the board</p>
                  <p className="truncate text-xs text-foreground/75">
                    {linkedCard ? (
                      <>
                        “{linkedCard.title}” in {linkedColumn?.name ?? "a column"}
                      </>
                    ) : (
                      "The linked card was removed from the board."
                    )}
                  </p>
                </div>
              </div>
              {linkedCard ? (
                <Button variant="subtle" size="sm" onClick={openLinkedCard}>
                  <ArrowUpRight aria-hidden="true" />
                  Open card
                </Button>
              ) : null}
            </div>
          ) : null}

          <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-4">
            <Field label="Title" htmlFor="idea-title">
              <Input
                id="idea-title"
                autoFocus
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  if (error) setError(null);
                }}
                placeholder="Share board with a teammate"
                maxLength={160}
              />
              {error ? (
                <p className="text-xs text-destructive" role="alert">
                  {error}
                </p>
              ) : null}
            </Field>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Priority" htmlFor="idea-priority">
                <Select value={priority} onValueChange={(value) => setPriority(value as Priority)}>
                  <SelectTrigger id="idea-priority">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORITIES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {PRIORITY_LABELS[value]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field label="Effort" hint={EFFORT_LABELS[effort]}>
                <Segmented
                  ariaLabel="Effort"
                  value={effort}
                  onChange={(value) => setEffort(value as Effort)}
                  options={EFFORTS.map((value) => ({ value, label: value }))}
                  className="w-fit"
                />
              </Field>

              {promoted ? (
                <div className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-foreground/75">Status</span>
                  <div className="flex h-9 items-center">
                    <span className="inline-flex items-center gap-1.5 rounded-md bg-info-soft px-2.5 py-1 text-xs font-medium text-info">
                      {IDEA_STATUS_LABELS.promoted}
                    </span>
                  </div>
                </div>
              ) : (
                <Field label="Status" htmlFor="idea-status">
                  <Select value={status} onValueChange={(value) => setStatus(value as EditableIdeaStatus)}>
                    <SelectTrigger id="idea-status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {EDITABLE_STATUSES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {IDEA_STATUS_LABELS[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            </div>

            <Field label="Notes" htmlFor="idea-description" hint="Markdown works here: headings, lists, checkboxes, code, and links.">
              <Textarea
                id="idea-description"
                rows={7}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder={"What is the idea?\nWhy does it matter?\n\n- First detail\n- Open question"}
                className="min-h-[160px]"
              />
            </Field>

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
                    Delete idea
                  </Button>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
                  Cancel
                </Button>
                {idea && !promoted ? (
                  <Button variant="secondary" onClick={() => void handlePromote()} disabled={pending}>
                    <ArrowUpRight aria-hidden="true" />
                    Promote to board
                  </Button>
                ) : null}
                <Button type="submit" variant="primary" disabled={pending}>
                  {createIdea.isPending || updateIdea.isPending
                    ? "Saving…"
                    : editing
                      ? "Save changes"
                      : "Save idea"}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete “${idea?.title ?? "this idea"}”?`}
        description="This removes the idea from your list. If it is already on the board, the card stays there. This cannot be undone."
        confirmLabel="Delete idea"
        onConfirm={async () => {
          if (!idea) return;
          await deleteIdea.mutateAsync({ id: idea.id });
          onOpenChange(false);
        }}
      />
    </>
  );
}
