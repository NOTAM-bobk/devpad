import { Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import type { Milestone } from "../../../shared/types";
import { useCreateMilestone, useDeleteMilestone, useUpdateMilestone } from "../../lib/workspace-mutations";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Field } from "../ui/field";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";

const dateInputClass = "[color-scheme:light] dark:[color-scheme:dark]";

interface MilestoneDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  milestone: Milestone | null;
  linkedCards?: number;
}

export function MilestoneDialog({ open, onOpenChange, projectId, milestone, linkedCards = 0 }: MilestoneDialogProps) {
  const createMilestone = useCreateMilestone(projectId);
  const updateMilestone = useUpdateMilestone(projectId);
  const deleteMilestone = useDeleteMilestone(projectId);

  const milestoneId = milestone?.id ?? null;
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startDate, setStartDate] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) {
      setConfirmDelete(false);
      return;
    }
    setTitle(milestone?.title ?? "");
    setDescription(milestone?.description ?? "");
    setStartDate(milestone?.start_date ?? "");
    setTargetDate(milestone?.target_date ?? "");
    setError(null);
    setDateError(null);
    setConfirmDelete(false);
    // Reset only when the dialog opens or switches to another milestone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, milestoneId]);

  const editing = Boolean(milestone);
  const pending = createMilestone.isPending || updateMilestone.isPending || deleteMilestone.isPending;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      setError("Give the milestone a title.");
      return;
    }
    if (startDate && targetDate && targetDate < startDate) {
      setDateError("The target date must be on or after the start date.");
      return;
    }
    const payload = {
      title: title.trim(),
      description: description.trim(),
      start_date: startDate || null,
      target_date: targetDate || null,
    };
    try {
      if (milestone) {
        await updateMilestone.mutateAsync({ id: milestone.id, patch: payload });
        toast.success("Milestone saved");
      } else {
        await createMilestone.mutateAsync(payload);
        toast.success("Milestone added");
      }
      onOpenChange(false);
    } catch {
      // hooks show the error toast
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => (!pending ? onOpenChange(next) : undefined)}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit milestone" : "New milestone"}</DialogTitle>
            <DialogDescription>
              Milestones mark phases on your roadmap. Give them dates to see them on the timeline.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-4">
            <Field label="Title" htmlFor="milestone-title">
              <Input
                id="milestone-title"
                autoFocus
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  if (error) setError(null);
                }}
                placeholder="Private beta"
                maxLength={80}
              />
              {error ? (
                <p className="text-xs text-destructive" role="alert">
                  {error}
                </p>
              ) : null}
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Start date" htmlFor="milestone-start" hint="Optional">
                <Input
                  id="milestone-start"
                  type="date"
                  value={startDate}
                  onChange={(event) => {
                    setStartDate(event.target.value);
                    if (dateError) setDateError(null);
                  }}
                  className={dateInputClass}
                />
              </Field>
              <Field label="Target date" htmlFor="milestone-target" hint="Optional">
                <Input
                  id="milestone-target"
                  type="date"
                  value={targetDate}
                  onChange={(event) => {
                    setTargetDate(event.target.value);
                    if (dateError) setDateError(null);
                  }}
                  className={dateInputClass}
                />
              </Field>
            </div>
            {dateError ? (
              <p className="text-xs text-destructive" role="alert">
                {dateError}
              </p>
            ) : null}

            <Field label="Description" htmlFor="milestone-description" hint="Optional">
              <Textarea
                id="milestone-description"
                rows={3}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="What should be true when this milestone is reached?"
                maxLength={2000}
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
                    Delete milestone
                  </Button>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={pending}>
                  {createMilestone.isPending || updateMilestone.isPending
                    ? "Saving…"
                    : editing
                      ? "Save changes"
                      : "Add milestone"}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete “${milestone?.title ?? "this milestone"}”?`}
        description={
          linkedCards > 0
            ? `${linkedCards} ${linkedCards === 1 ? "card stays" : "cards stay"} on the board and ${linkedCards === 1 ? "moves" : "move"} to the unassigned list. This cannot be undone.`
            : "This removes the milestone from your roadmap. This cannot be undone."
        }
        confirmLabel="Delete milestone"
        onConfirm={async () => {
          if (!milestone) return;
          await deleteMilestone.mutateAsync({ id: milestone.id });
          onOpenChange(false);
        }}
      />
    </>
  );
}
