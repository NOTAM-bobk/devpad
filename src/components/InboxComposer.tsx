import { PenLine, Send } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { useCapture } from "../lib/mutations";
import { MOD_KEY } from "../lib/utils";
import { Button } from "./ui/button";
import { Kbd } from "./ui/badge";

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
      className="rounded-2xl border border-border bg-surface p-3 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors focus-within:border-accent/70"
    >
      <div className="flex items-start gap-2.5">
        <PenLine className="mt-1.5 size-4 shrink-0 text-accent-strong" aria-hidden="true" />
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          rows={2}
          placeholder={placeholder ?? "Drop a raw thought, prompt, or link…"}
          aria-label="Capture a note"
          className="min-h-[3.25rem] w-full resize-y bg-transparent py-1 text-[15px] leading-relaxed text-text outline-none placeholder:text-text-3"
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5">
        <span className="text-xs text-text-3">{hint ?? "Links, prompts, and rough notes all work here."}</span>
        <Button type="submit" variant="primary" size="sm" disabled={!text.trim() || capture.isPending}>
          <Send aria-hidden="true" />
          {capture.isPending ? "Saving…" : "Capture"}
          <Kbd className="ml-0.5 hidden border-on-accent/20 bg-on-accent/10 text-on-accent sm:inline-flex">
            {MOD_KEY}↵
          </Kbd>
        </Button>
      </div>
    </form>
  );
}
