import { Copy, Eye, GitBranchPlus, MoreHorizontal, PencilLine, RotateCcw, Trash2, Wand2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { Prompt, Workspace } from "../../../shared/types";
import { useDeletePrompt, useCreatePromptVersion, useUpdatePrompt } from "../../lib/mutations";
import {
  cn,
  copyToClipboard,
  extractVariables,
  fillTemplate,
  formatRelative,
  groupPromptFamilies,
} from "../../lib/utils";
import { Markdown } from "../Markdown";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Input } from "../ui/input";
import { Segmented } from "../ui/segmented";
import { TagInput } from "../ui/tag-input";

interface PromptViewerProps {
  workspace: Workspace;
  promptId: string | null;
  onOpenChange: (open: boolean) => void;
}

interface Draft {
  title: string;
  body: string;
  targetTool: string;
  tags: string[];
}

const draftFrom = (prompt: Prompt): Draft => ({
  title: prompt.title,
  body: prompt.body,
  targetTool: prompt.target_tool,
  tags: prompt.tags,
});

const sameTags = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((tag, index) => tag === b[index]);

export function PromptViewer({ workspace, promptId, onOpenChange }: PromptViewerProps) {
  const projectId = workspace.project.id;
  const open = Boolean(promptId);
  const updatePrompt = useUpdatePrompt(projectId);
  const versionPrompt = useCreatePromptVersion(projectId);
  const deletePrompt = useDeletePrompt(projectId);

  const families = useMemo(() => groupPromptFamilies(workspace.prompts), [workspace.prompts]);
  const family = useMemo(
    () => (promptId ? families.find((entry) => entry.versions.some((version) => version.id === promptId)) : undefined),
    [families, promptId],
  );

  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>({ title: "", body: "", targetTool: "", tags: [] });
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [fillOpen, setFillOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const latest = family?.latest;
  const latestId = latest?.id ?? null;

  useEffect(() => {
    if (!open) {
      setConfirmDelete(false);
      return;
    }
    if (!latest) return;
    setSelectedVersionId(latest.id);
    setDraft(draftFrom(latest));
    setMode("write");
    setFillOpen(false);
    setValues({});
    // Reset only when the dialog opens for a different prompt family.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, latestId]);

  // If the selected version disappears (for example after a restore + refetch), fall back to the latest.
  useEffect(() => {
    if (!open || !family) return;
    if (!selectedVersionId || !family.versions.some((version) => version.id === selectedVersionId)) {
      setSelectedVersionId(family.latest.id);
    }
  }, [open, family, selectedVersionId]);

  if (!family || !latest) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent size="xl" className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Prompt not found</DialogTitle>
            <DialogDescription>This prompt was deleted or no longer exists in this project.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="primary" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  const viewing = family.versions.find((version) => version.id === selectedVersionId) ?? latest;
  const isLatest = viewing.id === latest.id;
  const displayBody = isLatest ? draft.body : viewing.body;
  const variables = extractVariables(displayBody);
  const dirty =
    isLatest &&
    (draft.title.trim() !== latest.title ||
      draft.body !== latest.body ||
      draft.targetTool.trim() !== latest.target_tool ||
      !sameTags(draft.tags, latest.tags));
  const pending = updatePrompt.isPending || versionPrompt.isPending;

  const selectVersion = (version: Prompt) => {
    setSelectedVersionId(version.id);
    setDraft(draftFrom(version));
    setFillOpen(false);
    setValues({});
  };

  const copyText = async (text: string, message: string) => {
    const ok = await copyToClipboard(text);
    if (ok) toast.success(message);
    else toast.error("Could not copy. Select the text and copy it manually.");
  };

  const saveChanges = async () => {
    if (!dirty || pending) return;
    try {
      await updatePrompt.mutateAsync({
        id: latest.id,
        patch: {
          title: draft.title.trim() || "Untitled prompt",
          body: draft.body,
          tags: draft.tags,
          target_tool: draft.targetTool.trim(),
        },
      });
      toast.success("Prompt saved");
    } catch {
      // hook shows the error toast
    }
  };

  const saveAsNewVersion = async () => {
    if (pending) return;
    try {
      const data = await versionPrompt.mutateAsync({
        id: latest.id,
        patch: {
          title: draft.title.trim() || latest.title,
          body: draft.body,
          tags: draft.tags,
          target_tool: draft.targetTool.trim(),
        },
      });
      setSelectedVersionId(data.prompt.id);
      setDraft(draftFrom(data.prompt));
      toast.success(`Saved as v${data.prompt.version}`);
    } catch {
      // hook shows the error toast
    }
  };

  const restoreVersion = async () => {
    if (pending) return;
    try {
      const data = await versionPrompt.mutateAsync({ id: viewing.id, patch: {} });
      setSelectedVersionId(data.prompt.id);
      setDraft(draftFrom(data.prompt));
      toast.success(`Restored v${viewing.version} as v${data.prompt.version}`);
    } catch {
      // hook shows the error toast
    }
  };

  const copyFilled = async () => {
    const filled = fillTemplate(displayBody, values);
    await copyText(filled, "Copied with your values");
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => (!pending ? onOpenChange(next) : undefined)}>
        <DialogContent size="xl" className="sm:max-w-3xl">
          <DialogHeader className="pr-14">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={isLatest ? "accent" : "neutral"}>
                v{viewing.version}
                {isLatest ? " · latest" : ""}
              </Badge>
              {viewing.target_tool ? <Badge variant="outline">{viewing.target_tool}</Badge> : null}
              <span className="text-xs text-muted-foreground">Updated {formatRelative(viewing.updated_at)}</span>
            </div>
            {isLatest ? (
              <input
                value={draft.title}
                onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))}
                aria-label="Prompt title"
                maxLength={140}
                placeholder="Prompt title"
                className="mt-1 w-full rounded-md bg-transparent font-display text-xl font-semibold tracking-[-0.02em] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
              />
            ) : (
              <DialogTitle className="mt-1 text-xl">{viewing.title}</DialogTitle>
            )}
            <DialogDescription className="sr-only">
              View the prompt, edit the latest version, copy it, fill variables, or restore an older version.
            </DialogDescription>
          </DialogHeader>

          {family.versions.length > 1 ? (
            <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Prompt versions">
              <span className="mr-1 text-xs text-muted-foreground">Versions</span>
              {family.versions.map((version) => {
                const active = version.id === viewing.id;
                return (
                  <button
                    key={version.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectVersion(version)}
                    className={cn(
                      "inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                      active
                        ? "border-primary/70 bg-brand-soft text-brand-strong"
                        : "border-border bg-card text-muted-foreground hover:border-input hover:text-foreground",
                    )}
                  >
                    v{version.version}
                    {version.id === latest.id ? " · latest" : ""}
                  </button>
                );
              })}
            </div>
          ) : null}

          {isLatest ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_200px]">
              <TagInput
                value={draft.tags}
                onChange={(tags) => setDraft((current) => ({ ...current, tags }))}
                placeholder="Add tags: ui, system, v1…"
              />
              <Input
                value={draft.targetTool}
                onChange={(event) => setDraft((current) => ({ ...current, targetTool: event.target.value }))}
                placeholder="Tool (Cursor, Claude…)"
                aria-label="Target tool"
                maxLength={60}
                list="prompt-tool-suggestions"
              />
              <datalist id="prompt-tool-suggestions">
                {["Cursor", "Claude", "ChatGPT", "Copilot", "Gemini", "v0", "Lovable", "Windsurf"].map((tool) => (
                  <option key={tool} value={tool} />
                ))}
              </datalist>
            </div>
          ) : viewing.tags.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {viewing.tags.map((tag) => (
                <Badge key={tag}>#{tag}</Badge>
              ))}
            </div>
          ) : null}

          {!isLatest ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/60 px-3.5 py-2.5 text-xs text-muted-foreground">
              <span>Viewing an older version.</span>
              <Button variant="subtle" size="sm" onClick={() => void restoreVersion()} disabled={pending}>
                <RotateCcw aria-hidden="true" />
                Restore
              </Button>
            </div>
          ) : null}

          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <Segmented
                size="sm"
                ariaLabel="Prompt editor mode"
                value={mode}
                onChange={setMode}
                options={[
                  { value: "write", label: "Write", icon: PencilLine },
                  { value: "preview", label: "Preview", icon: Eye },
                ]}
              />
              {!isLatest ? <span className="text-[11px] text-muted-foreground">Read only</span> : null}
            </div>

            {mode === "preview" ? (
              <div className="max-h-[42dvh] overflow-y-auto rounded-xl border border-border bg-card p-4">
                {displayBody.trim() ? <Markdown>{displayBody}</Markdown> : <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>}
              </div>
            ) : isLatest ? (
              <textarea
                value={draft.body}
                onChange={(event) => setDraft((current) => ({ ...current, body: event.target.value }))}
                rows={12}
                spellCheck={false}
                aria-label="Prompt body"
                placeholder="Write your prompt. Use {{variables}} for values you fill in at copy time."
                className="min-h-[280px] w-full resize-y rounded-xl border border-border bg-muted/50 p-4 font-mono text-[13px] leading-relaxed text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/25"
              />
            ) : (
              <pre className="max-h-[42dvh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-border bg-muted/50 p-4 font-mono text-[13px] leading-relaxed text-foreground">
                {viewing.body || "This prompt is empty."}
              </pre>
            )}
          </div>

          {variables.length > 0 ? (
            <div className="mt-4 rounded-xl border border-border bg-muted/40 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">Variables</span>
                  {variables.map((name) => (
                    <code
                      key={name}
                      className="rounded-md bg-brand-soft px-1.5 py-0.5 font-mono text-[11px] font-medium text-brand-strong"
                    >
                      {`{{${name}}}`}
                    </code>
                  ))}
                </div>
                <Button variant={fillOpen ? "secondary" : "subtle"} size="sm" onClick={() => setFillOpen((current) => !current)}>
                  <Wand2 aria-hidden="true" />
                  {fillOpen ? "Hide filler" : "Fill & copy"}
                </Button>
              </div>
              {fillOpen ? (
                <div className="mt-3 space-y-3">
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {variables.map((name) => (
                      <label key={name} className="flex flex-col gap-1">
                        <span className="font-mono text-[11px] text-muted-foreground">{name}</span>
                        <Input
                          value={values[name] ?? ""}
                          onChange={(event) => setValues((current) => ({ ...current, [name]: event.target.value }))}
                          placeholder={`Value for ${name}`}
                        />
                      </label>
                    ))}
                  </div>
                  <div className="flex justify-end">
                    <Button variant="primary" size="sm" onClick={() => void copyFilled()}>
                      <Copy aria-hidden="true" />
                      Copy filled prompt
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <DialogFooter className="flex-wrap gap-3 sm:justify-between">
            <div className="flex items-center gap-1.5">
              <Button variant="secondary" size="sm" onClick={() => void copyText(displayBody, "Prompt copied")}>
                <Copy aria-hidden="true" />
                Copy
              </Button>
              {isLatest ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="iconSm"
                      aria-label="More prompt actions"
                      className="text-muted-foreground"
                      disabled={pending}
                    >
                      <MoreHorizontal aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" side="top">
                    <DropdownMenuItem disabled={pending} onSelect={() => void saveAsNewVersion()}>
                      <GitBranchPlus aria-hidden="true" />
                      Save as new version
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="danger" onSelect={() => setConfirmDelete(true)}>
                      <Trash2 aria-hidden="true" />
                      Delete prompt
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
            {isLatest ? (
              <Button variant="primary" size="sm" onClick={() => void saveChanges()} disabled={!dirty || pending}>
                {updatePrompt.isPending ? "Saving…" : "Save changes"}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete “${latest.title}”?`}
        description={
          family.versions.length > 1
            ? `This deletes the prompt and its ${family.versions.length} versions. This cannot be undone.`
            : "This deletes the prompt. This cannot be undone."
        }
        confirmLabel="Delete prompt"
        onConfirm={async () => {
          await deletePrompt.mutateAsync({ id: family.rootId });
          onOpenChange(false);
        }}
      />
    </>
  );
}
