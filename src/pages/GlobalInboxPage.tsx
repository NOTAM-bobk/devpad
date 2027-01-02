import {
  FolderInput,
  Inbox,
  Lightbulb,
  ListChecks,
  MessageSquareCode,
  MoreHorizontal,
  Pencil,
  SquareKanban,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { HINT_LABELS, type InboxItem } from "../../shared/types";
import { InboxComposer } from "../components/InboxComposer";
import { InboxEditDialog } from "../components/InboxEditDialog";
import { Badge } from "../components/ui/badge";
import { Skeleton } from "../components/ui/skeleton";
import { Button } from "../components/ui/button";
import { Card } from "../components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { EmptyState } from "../components/ui/empty-state";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { useDocumentTitle } from "../hooks/use-debounced-value";
import { useConvertInboxItem, useDeleteInboxItem } from "../lib/mutations";
import { useGlobalInbox, useProjects } from "../lib/queries";
import { getRecentProjectIds } from "../lib/recent";
import { cn, formatRelative } from "../lib/utils";

type ConvertType = "idea" | "prompt" | "card" | "checklist";

const TYPE_OPTIONS: Array<{
  value: ConvertType;
  label: string;
  icon: LucideIcon;
  tab: string;
  toast: string;
}> = [
  { value: "idea", label: "Feature idea", icon: Lightbulb, tab: "ideas", toast: "feature idea" },
  { value: "prompt", label: "Prompt", icon: MessageSquareCode, tab: "prompts", toast: "prompt" },
  { value: "card", label: "Board card", icon: SquareKanban, tab: "roadmap", toast: "board card" },
  { value: "checklist", label: "Checklist task", icon: ListChecks, tab: "checklists", toast: "checklist task" },
];

export function GlobalInboxPage() {
  useDocumentTitle("Global inbox");
  const navigate = useNavigate();
  const { data: items, isLoading, isError, refetch } = useGlobalInbox();
  const { data: projects = [] } = useProjects();
  const deleteItem = useDeleteInboxItem(null);
  const [editing, setEditing] = useState<InboxItem | null>(null);
  const [converting, setConverting] = useState<InboxItem | null>(null);

  const list = items ?? [];

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="font-display text-[32px] leading-tight font-semibold tracking-[-0.03em] text-foreground sm:text-[36px]">
        Inbox
      </h1>

      <div className="mt-5">
        <InboxComposer projectId={null} placeholder="Capture a thought, link, or prompt…" />
      </div>

      {isLoading ? (
        <div className="mt-6 space-y-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={index} className="h-28 rounded-xl" />
          ))}
        </div>
      ) : isError ? (
        <div className="mt-6">
          <EmptyState
            icon={Inbox}
            title="Could not load the inbox"
            description="The server did not answer. Check your connection and try again."
            action={
              <Button variant="primary" onClick={() => void refetch()}>
                Try again
              </Button>
            }
          />
        </div>
      ) : list.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            compact
            icon={Inbox}
            title="Inbox zero"
            description="Nothing waiting. Press Ctrl/⌘ + K anywhere to capture a thought."
          />
        </div>
      ) : (
        <section className="mt-6" aria-label="Unsorted captures">
          <ul className="dp-stagger space-y-3">
            {list.map((item) => (
              <li key={item.id}>
                <Card className="dp-card gap-0 px-4 py-4 shadow-none">
                <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-foreground">{item.content}</p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{HINT_LABELS[item.item_type_hint]}</Badge>
                    <span className="text-xs text-muted-foreground">{formatRelative(item.created_at)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <Button variant="subtle" size="sm" onClick={() => setConverting(item)}>
                      <FolderInput aria-hidden="true" />
                      Send to project
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="iconSm"
                          aria-label="Note actions"
                          className="size-7 text-muted-foreground"
                        >
                          <MoreHorizontal aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setEditing(item)}>
                          <Pencil aria-hidden="true" />
                          Edit note
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="danger" onSelect={() => deleteItem.mutate(item.id)}>
                          <Trash2 aria-hidden="true" />
                          Delete note
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      )}

      <InboxEditDialog
        open={Boolean(editing)}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        item={editing}
        projectId={null}
      />

      <ConvertGlobalDialog
        item={converting}
        onOpenChange={(open) => {
          if (!open) setConverting(null);
        }}
        projects={projects}
        onOpenProjectPicker={() => {
          setConverting(null);
          navigate("/", { state: { createProject: true } });
        }}
      />
    </div>
  );
}

function ConvertGlobalDialog({
  item,
  onOpenChange,
  projects,
  onOpenProjectPicker,
}: {
  item: InboxItem | null;
  onOpenChange: (open: boolean) => void;
  projects: Array<{ id: string; name: string; status: string }>;
  onOpenProjectPicker: () => void;
}) {
  const navigate = useNavigate();
  const convert = useConvertInboxItem();
  const [projectId, setProjectId] = useState("");
  const [type, setType] = useState<ConvertType>("idea");

  const candidates = useMemo(() => projects.filter((project) => project.status !== "archived"), [projects]);

  useEffect(() => {
    if (!item) return;
    setType("idea");
    const recent = getRecentProjectIds();
    const preferred =
      candidates.find((project) => recent.includes(project.id)) ?? candidates[0] ?? projects[0] ?? null;
    setProjectId(preferred?.id ?? "");
  }, [item, candidates, projects]);

  const selectedType = TYPE_OPTIONS.find((option) => option.value === type) ?? TYPE_OPTIONS[0];

  const handleConvert = () => {
    if (!item || !projectId) return;
    convert.mutate(
      { inboxId: item.id, sourceProjectId: null, targetProjectId: projectId, type },
      {
        onSuccess: () => {
          const projectName = projects.find((project) => project.id === projectId)?.name ?? "project";
          onOpenChange(false);
          toast.success(`Saved to ${projectName} as a ${selectedType.toast}`, {
            action: {
              label: "View",
              onClick: () => navigate(`/projects/${projectId}/${selectedType.tab}`),
            },
          });
        },
      },
    );
  };

  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => (!convert.isPending ? onOpenChange(open) : undefined)}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Send to a project</DialogTitle>
          <DialogDescription>The note moves out of the global inbox.</DialogDescription>
        </DialogHeader>

        {item ? (
          <blockquote className="mt-4 line-clamp-3 rounded-lg border border-border bg-muted/60 px-3.5 py-2.5 text-sm leading-relaxed text-muted-foreground">
            {item.content}
          </blockquote>
        ) : null}

        {candidates.length === 0 && projects.length === 0 ? (
          <div className="mt-5 rounded-xl border border-dashed border-input px-4 py-6 text-center">
            <p className="text-sm text-muted-foreground">Create a project first.</p>
            <Button variant="primary" className="mt-3" onClick={onOpenProjectPicker}>
              New project
            </Button>
          </div>
        ) : (
          <>
            <div className="mt-5 space-y-4">
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium text-foreground">Project</span>
                <Select value={projectId} onValueChange={setProjectId}>
                  <SelectTrigger aria-label="Project">
                    <SelectValue placeholder="Choose a project" />
                  </SelectTrigger>
                  <SelectContent>
                    {projects.map((project) => (
                      <SelectItem key={project.id} value={project.id} disabled={project.status === "archived"}>
                        {project.name}
                        {project.status === "archived" ? " (archived)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium text-foreground">Convert to</span>
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Convert to">
                  {TYPE_OPTIONS.map((option) => {
                    const active = option.value === type;
                    const Icon = option.icon;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setType(option.value)}
                        className={cn(
                          "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-[border-color,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "border-primary bg-brand-soft"
                            : "border-border bg-card hover:border-input hover:bg-muted/60",
                        )}
                      >
                        <Icon
                          className={cn("size-4 shrink-0", active ? "text-brand-strong" : "text-muted-foreground")}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 truncate text-sm font-medium text-foreground">{option.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={convert.isPending}>
                Cancel
              </Button>
              <Button variant="primary" onClick={handleConvert} disabled={!projectId || convert.isPending}>
                {convert.isPending ? "Sending…" : "Send to project"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
