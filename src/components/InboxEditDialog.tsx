import { useEffect, useState, type FormEvent } from "react";
import { HINT_LABELS, INBOX_HINTS, type InboxHint, type InboxItem } from "../../shared/types";
import { useUpdateInboxItem } from "../lib/mutations";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Field } from "./ui/field";
import { Textarea } from "./ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

interface InboxEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: InboxItem | null;
  projectId: string | null;
}

export function InboxEditDialog({ open, onOpenChange, item, projectId }: InboxEditDialogProps) {
  const update = useUpdateInboxItem(projectId);
  const [content, setContent] = useState("");
  const [hint, setHint] = useState<InboxHint>("note");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !item) return;
    setContent(item.content);
    setHint(item.item_type_hint);
    setError(null);
  }, [open, item]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!item) return;
    if (!content.trim()) {
      setError("Write something to save.");
      return;
    }
    try {
      await update.mutateAsync({ id: item.id, content: content.trim(), item_type_hint: hint });
      onOpenChange(false);
    } catch {
      // hook shows the error toast
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!update.isPending ? onOpenChange(next) : undefined)}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Edit note</DialogTitle>
          <DialogDescription>Fix a typo or change how this capture is labeled.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-4">
          <Field label="Note" htmlFor="inbox-edit-content">
            <Textarea
              id="inbox-edit-content"
              autoFocus
              rows={5}
              value={content}
              onChange={(event) => {
                setContent(event.target.value);
                if (error) setError(null);
              }}
              maxLength={20000}
            />
            {error ? (
              <p className="text-xs text-destructive" role="alert">
                {error}
              </p>
            ) : null}
          </Field>
          <Field label="Type" htmlFor="inbox-edit-hint" className="sm:max-w-[200px]">
            <Select value={hint} onValueChange={(value) => setHint(value as InboxHint)}>
              <SelectTrigger id="inbox-edit-hint">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INBOX_HINTS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {HINT_LABELS[option]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={update.isPending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={update.isPending}>
              {update.isPending ? "Saving…" : "Save note"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
