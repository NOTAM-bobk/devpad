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
import { Button } from "../components/ui/button";
import { ConfirmDialog } from "../components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { EmptyState } from "../components/ui/empty-state";
import { Progress } from "../components/ui/progress";
import { Skeleton } from "../components/ui/badge";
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
        <Skeleton className="h-5 w-24" />
        <Skeleton className="mt-5 h-10 w-2/3 max-w-md" />
        <Skeleton className="mt-4 h-5 w-full max-w-xl" />
        <Skeleton className="mt-6 h-12 w-full rounded-2xl" />
        <div className="mt-5 flex gap-2">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-9 w-24" />
          ))}
        </div>
        <Skeleton className="mt-6 h-40 w-full rounded-2xl" />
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
            <Button variant="primary" asChild>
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
          action={
            <Button variant="primary" onClick={() => void refetch()}>
              Try again
            </Button>
          }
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
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-md text-[13px] font-medium text-text-2 transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          All projects
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => openQuickCapture({ projectId: project.id })}>
            <PenLine aria-hidden="true" />
            Capture
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" size="sm" disabled={copyingBrief || exporting}>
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
              <Button variant="secondary" size="iconSm" aria-label="Project actions">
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

      <div className="mt-4 flex items-start gap-3.5">
        <span
          aria-hidden="true"
          className="mt-2 hidden size-3 shrink-0 rounded-full sm:block"
          style={{ background: colorHex(project.color) }}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="break-words font-display text-[28px] font-semibold leading-tight tracking-[-0.03em] text-text sm:text-[34px]">
              {project.name}
            </h1>
            <StatusBadge status={project.status} className="translate-y-0.5" />
          </div>
          {project.summary ? (
            <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-text-2">{project.summary}</p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            {project.tech_stack.map((item) => (
              <span
                key={item}
                className="rounded-md border border-border/70 bg-surface-2 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-text-2"
              >
                {item}
              </span>
            ))}
            {project.tags.map((item) => (
              <span key={item} className="text-xs text-text-3">
                #{item}
              </span>
            ))}
            <span className="inline-flex items-center gap-1 text-xs text-text-3">
              <Clock3 className="size-3" aria-hidden="true" />
              Updated {formatRelative(project.updated_at)}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-5 flex flex-col gap-2.5 border-y border-border py-3.5 sm:flex-row sm:items-center sm:gap-5">
        <div className="flex shrink-0 items-baseline gap-2">
          <span className="font-display text-[22px] font-semibold leading-none tracking-[-0.02em] text-text">
            {project.progress}%
          </span>
          <span className="text-xs font-medium text-text-3">complete</span>
        </div>
        <Progress
          value={project.progress}
          color={colorHex(project.color)}
          className="h-2 flex-1"
          label={`${project.name} progress`}
        />
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-3">
          <span>
            <span className="font-medium text-text-2">
              {counts.cards_done}/{counts.cards}
            </span>{" "}
            cards done
          </span>
          <span>
            <span className="font-medium text-text-2">
              {counts.checklist_done}/{counts.checklist_items}
            </span>{" "}
            tasks checked
          </span>
        </div>
      </div>

      <nav aria-label="Project sections" className="dp-no-scrollbar mt-4 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border">
        {TABS.map((tab) => {
          const active = activeTab === tab.key;
          const count = tabCounts[tab.key];
          return (
            <Link
              key={tab.key}
              to={`/projects/${project.id}/${tab.key}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative inline-flex h-10 shrink-0 items-center gap-1.5 rounded-t-lg px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                active ? "text-text" : "text-text-2 hover:text-text",
              )}
            >
              <tab.icon
                className={cn("size-3.5", active ? "text-accent-strong" : "text-text-3")}
                aria-hidden="true"
              />
              {tab.label}
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-4",
                  active ? "bg-accent-soft text-accent-strong" : "bg-surface-2 text-text-3",
                )}
              >
                {count}
              </span>
              {active ? (
                <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-accent" aria-hidden="true" />
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="mt-5">
        <Outlet context={workspace} />
      </div>

      <ProjectDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        project={project}
      />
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
