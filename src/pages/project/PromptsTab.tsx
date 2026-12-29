import { Braces, Copy, MessageSquareCode, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import type { Prompt } from "../../../shared/types";
import { PromptViewer } from "../../components/project/PromptViewer";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../../components/ui/dialog";
import { EmptyState } from "../../components/ui/empty-state";
import { Field, Input, Textarea } from "../../components/ui/input";
import { TagInput } from "../../components/ui/tag-input";
import { useCreatePrompt } from "../../lib/mutations";
import {
  cn,
  copyToClipboard,
  extractVariables,
  formatRelative,
  groupPromptFamilies,
} from "../../lib/utils";
import { useProjectWorkspace } from "./useProjectWorkspace";

const TOOL_SUGGESTIONS = ["Cursor", "Claude", "ChatGPT", "Copilot", "Gemini", "v0", "Lovable", "Windsurf"];

export function PromptsTab() {
  const ws = useProjectWorkspace();
  const projectId = ws.project.id;
  const [searchParams, setSearchParams] = useSearchParams();
  const promptParam = searchParams.get("prompt");
  const [query, setQuery] = useState("");
  const [activeTag, setActiveTag] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);

  const families = useMemo(() => groupPromptFamilies(ws.prompts), [ws.prompts]);
  const allTags = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const family of families) {
      for (const tag of family.latest.tags) {
        const key = tag.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          out.push(tag);
        }
      }
    }
    return out.sort((a, b) => a.localeCompare(b));
  }, [families]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return families.filter((family) => {
      const { latest } = family;
      if (activeTag !== "all" && !latest.tags.some((tag) => tag.toLowerCase() === activeTag.toLowerCase())) {
        return false;
      }
      if (!needle) return true;
      return (
        latest.title.toLowerCase().includes(needle) ||
        latest.body.toLowerCase().includes(needle) ||
        latest.target_tool.toLowerCase().includes(needle) ||
        latest.tags.some((tag) => tag.toLowerCase().includes(needle))
      );
    });
  }, [families, query, activeTag]);

  const setPromptParam = (id: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (id) next.set("prompt", id);
    else next.delete("prompt");
    setSearchParams(next, { replace: true });
  };

  // Drop a deep-link parameter that points to a prompt that no longer exists.
  useEffect(() => {
    if (!promptParam) return;
    if (!ws.prompts.some((prompt) => prompt.id === promptParam)) {
      const next = new URLSearchParams(searchParams);
      next.delete("prompt");
      setSearchParams(next, { replace: true });
    }
  }, [promptParam, ws.prompts, searchParams, setSearchParams]);

  const copyPrompt = async (prompt: Prompt) => {
    const ok = await copyToClipboard(prompt.body);
    if (ok) toast.success("Prompt copied");
    else toast.error("Could not copy to the clipboard.");
  };

  const filtersActive = query.trim().length > 0 || activeTag !== "all";
  const viewerPromptId = promptParam && ws.prompts.some((prompt) => prompt.id === promptParam) ? promptParam : null;

  return (
    <div>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-text-3" aria-hidden="true" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter prompts…"
              aria-label="Filter prompts"
              className="h-9 pl-8.5"
            />
          </div>
          {allTags.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter prompts by tag">
              <button
                type="button"
                aria-pressed={activeTag === "all"}
                onClick={() => setActiveTag("all")}
                className={cn(
                  "inline-flex h-7 items-center rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  activeTag === "all"
                    ? "border-transparent bg-text text-bg"
                    : "border-border bg-surface text-text-2 hover:border-border-strong hover:text-text",
                )}
              >
                All
              </button>
              {allTags.map((tag) => {
                const active = activeTag.toLowerCase() === tag.toLowerCase();
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActiveTag(active ? "all" : tag)}
                    className={cn(
                      "inline-flex h-7 items-center rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      active
                        ? "border-accent/70 bg-accent-soft text-accent-strong"
                        : "border-border bg-surface text-text-2 hover:border-border-strong hover:text-text",
                    )}
                  >
                    #{tag}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
        <Button variant="primary" onClick={() => setCreateOpen(true)}>
          <Plus aria-hidden="true" />
          New prompt
        </Button>
      </div>

      {ws.prompts.length === 0 ? (
        <div className="mt-5">
          <EmptyState
            icon={MessageSquareCode}
            title="Save the prompts that work"
            description="Keep your best system prompts, UI briefs, and debugging instructions here. Tag them, version them, and copy with one click."
            action={
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                <Plus aria-hidden="true" />
                New prompt
              </Button>
            }
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-5">
          <EmptyState
            compact
            icon={Search}
            title="No prompts match"
            description="Try a different word or clear the tag filter."
            action={
              filtersActive ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setQuery("");
                    setActiveTag("all");
                  }}
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {filtered.map((family) => {
            const prompt = family.latest;
            const variables = extractVariables(prompt.body);
            return (
              <article
                key={family.rootId}
                className="group relative flex flex-col rounded-2xl border border-border bg-surface p-4 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-[0_12px_30px_-18px_rgba(0,0,0,0.3)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="min-w-0 font-display text-[17px] font-semibold leading-snug tracking-[-0.015em] text-text">
                    <button
                      type="button"
                      onClick={() => setPromptParam(prompt.id)}
                      className="rounded-sm text-left outline-none after:absolute after:inset-0 after:rounded-2xl"
                    >
                      {prompt.title}
                    </button>
                  </h3>
                  <Button
                    variant="ghost"
                    size="iconSm"
                    aria-label={`Copy ${prompt.title}`}
                    className="relative z-10 -mr-1 -mt-1 shrink-0"
                    onClick={() => void copyPrompt(prompt)}
                  >
                    <Copy aria-hidden="true" />
                  </Button>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge variant={prompt.version > 1 ? "accent" : "outline"}>v{prompt.version}</Badge>
                  {prompt.target_tool ? <Badge variant="outline">{prompt.target_tool}</Badge> : null}
                  {prompt.tags.slice(0, 3).map((tag) => (
                    <Badge key={tag}>#{tag}</Badge>
                  ))}
                  {prompt.tags.length > 3 ? (
                    <span className="text-[11px] text-text-3">+{prompt.tags.length - 3}</span>
                  ) : null}
                </div>

                <pre className="mt-3 max-h-[7.25rem] overflow-hidden whitespace-pre-wrap break-words rounded-xl border border-border/70 bg-surface-2/50 p-3 font-mono text-xs leading-relaxed text-text-2">
                  {prompt.body.trim() ? prompt.body : "Empty prompt. Open it to start writing."}
                </pre>

                <div className="mt-3 flex flex-1 items-end justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-3">
                    {variables.length > 0 ? (
                      <span className="inline-flex items-center gap-1 text-accent-strong">
                        <Braces className="size-3" aria-hidden="true" />
                        {variables.length} {variables.length === 1 ? "variable" : "variables"}
                      </span>
                    ) : null}
                    <span>Updated {formatRelative(prompt.updated_at)}</span>
                  </div>
                  <span className="text-xs font-medium text-text-3 transition-colors group-hover:text-accent-strong">
                    Open
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <PromptViewer workspace={ws} promptId={viewerPromptId} onOpenChange={(open) => (!open ? setPromptParam(null) : undefined)} />

      <PromptCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        projectId={projectId}
        onCreated={(prompt) => setPromptParam(prompt.id)}
      />
    </div>
  );
}

function PromptCreateDialog({
  open,
  onOpenChange,
  projectId,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  onCreated: (prompt: Prompt) => void;
}) {
  const createPrompt = useCreatePrompt(projectId);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tool, setTool] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setBody("");
    setTool("");
    setTags([]);
    setError(null);
  }, [open]);

  const variables = useMemo(() => extractVariables(body), [body]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      setError("Give the prompt a title.");
      return;
    }
    try {
      const data = await createPrompt.mutateAsync({
        title: title.trim(),
        body,
        tags,
        target_tool: tool.trim(),
      });
      toast.success("Prompt saved");
      onOpenChange(false);
      onCreated(data.prompt);
    } catch {
      // hook shows the error toast
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!createPrompt.isPending ? onOpenChange(next) : undefined)}>
      <DialogContent size="lg" className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New prompt</DialogTitle>
          <DialogDescription>
            Save a prompt you want to reuse. Wrap changeable parts in double braces, like{" "}
            <code className="rounded bg-surface-2 px-1 font-mono text-[12px]">{"{{goal}}"}</code>.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
            <Field label="Title" htmlFor="prompt-title">
              <Input
                id="prompt-title"
                autoFocus
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  if (error) setError(null);
                }}
                placeholder="Hydration dashboard UI"
                maxLength={140}
              />
              {error ? (
                <p className="text-xs text-danger" role="alert">
                  {error}
                </p>
              ) : null}
            </Field>
            <Field label="Tool" htmlFor="prompt-tool" hint="Optional">
              <Input
                id="prompt-tool"
                value={tool}
                onChange={(event) => setTool(event.target.value)}
                placeholder="Cursor, Claude…"
                maxLength={60}
                list="new-prompt-tools"
              />
              <datalist id="new-prompt-tools">
                {TOOL_SUGGESTIONS.map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>
            </Field>
          </div>

          <Field label="Tags" htmlFor="prompt-tags">
            <TagInput id="prompt-tags" value={tags} onChange={setTags} placeholder="ui, system, v1…" />
          </Field>

          <Field label="Prompt" htmlFor="prompt-body">
            <Textarea
              id="prompt-body"
              rows={10}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              spellCheck={false}
              placeholder={"You are helping build…\n\n## Task\n…\n\n## Output\n…"}
              className="min-h-[240px] resize-y font-mono text-[13px] leading-relaxed"
            />
          </Field>

          {variables.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-xs text-text-3">
                <Braces className="size-3" aria-hidden="true" />
                Variables
              </span>
              {variables.map((name) => (
                <code
                  key={name}
                  className="rounded-md bg-accent-soft px-1.5 py-0.5 font-mono text-[11px] font-medium text-accent-strong"
                >
                  {`{{${name}}}`}
                </code>
              ))}
            </div>
          ) : null}

          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={createPrompt.isPending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={createPrompt.isPending}>
              {createPrompt.isPending ? "Saving…" : "Save prompt"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
