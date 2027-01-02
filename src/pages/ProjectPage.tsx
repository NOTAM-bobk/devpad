import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Clock3,
  Download,
  FolderKanban,
  FolderOpen,
  Inbox,
  Lightbulb,
  ListChecks,
  MessageSquareCode,
  MoreHorizontal,
  Pencil,
  PenLine,
  SquareKanban,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { Link, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { colorHex, type TabKey } from "../../shared/types";
import { ProjectDialog } from "../components/project/ProjectDialog";
import { useQuickCapture } from "../components/QuickCapture";
import { StatusBadge } from "../components/StatusBadge";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card } from "../components/ui/card";
import { ConfirmDialog } from "../components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { EmptyState } from "../components/ui/empty-state";
import { Skeleton } from "../components/ui/skeleton";
import { useDocumentTitle } from "../hooks/use-debounced-value";
import { ApiError } from "../lib/api";
import { downloadProjectExport, getProjectBrief } from "../lib/export-client";
import { useDeleteProject, useUpdateProject } from "../lib/mutations";
import { useWorkspace } from "../lib/queries";
import { cn, copyToClipboard, formatRelative } from "../lib/utils";

const TABS: Array<{ key: TabKey; label: string; icon: typeof Inbox }> = [
  { key: "inbox", label: "Inbox", icon: Inbox },
  { key: "prompts", label: "Prompts", icon: MessageSquareCode },
  { key: "roadmap", label: "Roadmap", icon: SquareKanban },
  { key: "ideas", label: "Ideas", icon: Lightbulb },
  { key: "checklists", label: "Checklists", icon: ListChecks },
  { key: "files", label: "Files", icon: FolderOpen },
];

export function ProjectPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { openQuickCapture } = useQuickCapture();
  const { data: workspace, isLoading, isError, error, refetch } = useWorkspace(projectId);
  const updateProject = useUpdateProject();
  const deleteProject = useDeleteProject();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [copyingBrief, setCopyingBrief] = useState(false);
  const [exporting, setExporting] = useState(false);

  useDocumentTitle(workspace ? workspace.project.name : "Project");

  if (isLoading) {
    return (
      <div>
        <Skeleton className="h-8 w-28" />
        <Skeleton className="mt-5 h-10 w-2/3 max-w-md" />
        <Skeleton className="mt-3 h-5 w-full max-w-xl" />
        <Skeleton className="mt-6 h-12 w-full rounded-xl" />
        <div className="mt-5 flex gap-2">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-9 w-24" />
          ))}
        </div>
        <Skeleton className="mt-6 h-40 w-full rounded-xl" />
      </div>
    );
  }

  const notFound = isError && error instanceof ApiError && error.status === 404;

  if (notFound || (!isLoading && !workspace && !isError)) {
    return (
      <div className="mx-auto mt-10 max-w-xl">
        <EmptyState
          icon={FolderKanban}
          title="Project not found"
          description="This project may have been deleted, or the link is out of date."
          action={
            <Button asChild>
              <Link to="/">Back to projects</Link>
            </Button>
          }
        />
      </div>
    );
  }

  if (isError || !workspace) {
    return (
      <div className="mx-auto mt-10 max-w-xl">
        <EmptyState
          icon={FolderKanban}
          title="Could not load this project"
          description="The server did not answer. Check your connection and try again."
          action={<Button onClick={() => void refetch()}>Try again</Button>}
        />
      </div>
    );
  }

  const project = workspace.project;
  const counts = project.counts;
  const activeTab = location.pathname.split("/")[3] ?? "inbox";
  const tabCounts: Record<TabKey, number> = {
    inbox: counts.inbox,
    prompts: counts.prompts,
    roadmap: counts.cards,
    ideas: counts.ideas,
    checklists: counts.checklists,
    files: counts.resources,
  };

  const handleExport = async (format: "zip" | "json") => {
    if (exporting) return;
    setExporting(true);
    try {
      await downloadProjectExport(project.id, format);
      toast.success(format === "zip" ? "Markdown bundle downloaded" : "JSON backup downloaded");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not build the export. Try again.");
    } finally {
      setExporting(false);
    }
  };

  const handleCopyBrief = async () => {
    setCopyingBrief(true);
    try {
      const text = await getProjectBrief(project.id);
      const ok = await copyToClipboard(text);
      if (ok) {
        toast.success("Project brief copied", {
          description: "Paste it into your AI assistant to share full project context.",
        });
      } else {
        toast.error("Could not copy automatically. Use Export → Markdown bundle instead.");
      }
    } catch {
      toast.error("Could not build the brief. Try again.");
    } finally {
      setCopyingBrief(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" asChild className="-ml-2.5 text-muted-foreground">
          <Link to="/">
            <ArrowLeft aria-hidden="true" />
            All projects
          </Link>
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => openQuickCapture({ projectId: project.id })}>
            <PenLine aria-hidden="true" />
            Capture
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" disabled={copyingBrief || exporting}>
                <Download aria-hidden="true" />
                {exporting ? "Preparing…" : "Export"}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void handleExport("zip")}>
                <Download aria-hidden="true" />
                Markdown bundle (.zip)
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void handleExport("json")}>
                <Download aria-hidden="true" />
                JSON backup
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void handleCopyBrief()}>
                <MessageSquareCode aria-hidden="true" />
                Copy AI brief
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="iconSm" aria-label="Project actions">
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setEditOpen(true)}>
                <Pencil aria-hidden="true" />
                Edit project
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  updateProject.mutate({
                    id: project.id,
                    patch: { status: project.status === "archived" ? "building" : "archived" },
                    successMessage: project.status === "archived" ? "Project restored" : "Project archived",
                  })
                }
              >
                {project.status === "archived" ? (
                  <ArchiveRestore aria-hidden="true" />
                ) : (
                  <Archive aria-hidden="true" />
                )}
                {project.status === "archived" ? "Restore project" : "Archive project"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="danger" onSelect={() => setDeleteOpen(true)}>
                <Trash2 aria-hidden="true" />
                Delete project
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="mt-4 flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-2.5 hidden size-2.5 shrink-0 rounded-full sm:block"
          style={{ background: colorHex(project.color) }}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="font-display text-[28px] leading-tight font-semibold tracking-[-0.03em] break-words text-foreground sm:text-[34px]">
              {project.name}
            </h1>
            <StatusBadge status={project.status} />
          </div>
          {project.summary ? (
            <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">{project.summary}</p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            {project.tech_stack.map((item) => (
              <Badge key={item} variant="secondary" className="font-mono text-[10.5px] font-medium">
                {item}
              </Badge>
            ))}
            {project.tags.map((item) => (
              <span key={item} className="text-xs text-muted-foreground">
                #{item}
              </span>
            ))}
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Clock3 className="size-3" aria-hidden="true" />
              Updated {formatRelative(project.updated_at)}
            </span>
          </div>
        </div>
      </div>

      <Card className="mt-6 grid grid-cols-3 gap-0 divide-x divide-border py-0 shadow-none">
        <dl className="contents">
        <div className="flex flex-col justify-between gap-1 px-4 py-4 sm:px-6 sm:py-5">
          <dt className="text-xs leading-tight font-medium text-muted-foreground">Cards done</dt>
          <dd className="text-2xl font-semibold tracking-tight text-foreground tabular-nums sm:text-3xl">
            {counts.cards_done} / {counts.cards}
          </dd>
        </div>
        <div className="flex flex-col justify-between gap-1 px-4 py-4 sm:px-6 sm:py-5">
          <dt className="text-xs leading-tight font-medium text-muted-foreground">Tasks checked</dt>
          <dd className="text-2xl font-semibold tracking-tight text-foreground tabular-nums sm:text-3xl">
            {counts.checklist_done} / {counts.checklist_items}
          </dd>
        </div>
        <div className="flex flex-col justify-between gap-1 px-4 py-4 sm:px-6 sm:py-5">
          <dt className="text-xs leading-tight font-medium text-muted-foreground">Prompts saved</dt>
          <dd className="text-2xl font-semibold tracking-tight text-foreground tabular-nums sm:text-3xl">{counts.prompts}</dd>
        </div>
        </dl>
      </Card>

      <nav aria-label="Project sections" className="dp-no-scrollbar mt-5 overflow-x-auto">
        <div className="inline-flex h-10 items-center gap-0.5 rounded-full bg-muted p-1 text-muted-foreground">
          {TABS.map((tab) => {
            const active = activeTab === tab.key;
            const count = tabCounts[tab.key];
            return (
              <Link
                key={tab.key}
                to={`/projects/${project.id}/${tab.key}`}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex h-full items-center gap-1.5 rounded-full px-3.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                  active
                    ? "bg-background text-foreground shadow-sm dark:bg-accent"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <tab.icon
                  className={cn("size-3.5", active ? "text-foreground" : "text-muted-foreground")}
                  aria-hidden="true"
                />
                {tab.label}
                <span className="font-mono text-[11px] leading-none tabular-nums text-muted-foreground">{count}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <div className="mt-5">
        <Outlet context={workspace} />
      </div>

      <ProjectDialog open={editOpen} onOpenChange={setEditOpen} project={project} />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete “${project.name}”?`}
        description="This removes the project and everything in it: prompts, cards, checklists, files, and links. This cannot be undone."
        confirmLabel="Delete project"
        onConfirm={async () => {
          await deleteProject.mutateAsync(project.id);
          navigate("/");
        }}
      />
    </div>
  );
}
