import { PenLine, Send } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { useCapture } from "../lib/mutations";
import { MOD_KEY } from "../lib/utils";
import { Button } from "./ui/button";
import { Kbd } from "./ui/kbd";

interface InboxComposerProps {
  projectId: string | null;
  placeholder?: string;
  hint?: string;
}

/** Capture box used on the project Inbox tab and the global Inbox page. */
export function InboxComposer({ projectId, placeholder, hint }: InboxComposerProps) {
  const capture = useCapture();
  const [text, setText] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const submit = () => {
    const content = text.trim();
    if (!content || capture.isPending) return;
    capture.mutate(
      { project_id: projectId, content },
      {
        onSuccess: () => {
          toast.success(projectId ? "Saved to inbox" : "Saved to global inbox");
          setText("");
          requestAnimationFrame(() => textareaRef.current?.focus());
        },
      },
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      submit();
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="rounded-xl border border-border bg-card p-3 transition-colors focus-within:border-ring"
    >
      <div className="flex items-start gap-2.5">
        <PenLine className="mt-1.5 size-4 shrink-0 text-brand-strong" aria-hidden="true" />
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          rows={2}
          placeholder={placeholder ?? "Drop a raw thought, prompt, or link…"}
          aria-label="Capture a note"
          className="min-h-[3.25rem] w-full resize-y bg-transparent py-1 text-[15px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground"
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5">
        <span className="text-xs text-muted-foreground">{hint ?? "Links, prompts, and rough notes all work here."}</span>
        <Button type="submit" variant="primary" size="sm" disabled={!text.trim() || capture.isPending}>
          <Send aria-hidden="true" />
          {capture.isPending ? "Saving…" : "Capture"}
          <Kbd className="ml-0.5 hidden border-primary-foreground/20 bg-primary-foreground/10 text-primary-foreground sm:inline-flex">
            {MOD_KEY}↵
          </Kbd>
        </Button>
      </div>
    </form>
  );
}
