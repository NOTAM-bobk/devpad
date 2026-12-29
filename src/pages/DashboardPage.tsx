import {
  Archive,
  ArchiveRestore,
  Download,
  FolderKanban,
  FolderOpen,
  ListChecks,
  MessageSquareCode,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  SquareKanban,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { colorHex, type ProjectSummary } from "../../shared/types";
import { LogoMark } from "../components/Logo";
import { ProjectDialog } from "../components/project/ProjectDialog";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Skeleton } from "../components/ui/badge";
import { useDocumentTitle } from "../hooks/use-debounced-value";
import { api, type ImportResponse } from "../lib/api";
import { downloadProjectExport } from "../lib/export-client";
import { useCreateSampleProject, useDeleteProject, useUpdateProject } from "../lib/mutations";
import { useProjects } from "../lib/queries";
import { cn, formatRelative } from "../lib/utils";

type FilterKey = "active" | "idea" | "building" | "paused" | "shipped" | "archived";
type SortKey = "updated" | "name" | "progress";

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: "active", label: "Active" },
  { key: "idea", label: "Idea" },
  { key: "building", label: "Building" },
  { key: "paused", label: "Paused" },
  { key: "shipped", label: "Shipped" },
  { key: "archived", label: "Archived" },
];

function matchesFilter(project: ProjectSummary, filter: FilterKey): boolean {
  return filter === "active" ? project.status !== "archived" : project.status === filter;
}

const FEATURES = [
  { icon: MessageSquareCode, label: "Prompt library" },
  { icon: SquareKanban, label: "Kanban + timeline" },
  { icon: ListChecks, label: "Nested checklists" },
  { icon: FolderOpen, label: "Files & links" },
];

export function DashboardPage() {
  useDocumentTitle("Projects");
  const navigate = useNavigate();
  const location = useLocation();
  const { data: projects, isLoading, isError, refetch } = useProjects();
  const updateProject = useUpdateProject();
  const deleteProject = useDeleteProject();
  const sampleProject = useCreateSampleProject();

  const [filter, setFilter] = useState<FilterKey>("active");
  const [tag, setTag] = useState("all");
  const [sort, setSort] = useState<SortKey>("updated");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectSummary | null>(null);
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  const [importing, setImporting] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const state = location.state as { createProject?: boolean } | null;
    if (state?.createProject) {
      setEditing(null);
      setDialogOpen(true);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);

  const allProjects = projects ?? [];
  const allTags = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const project of allProjects) {
      for (const item of project.tags) {
        const key = item.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          out.push(item);
        }
      }
    }
    return out.sort((a, b) => a.localeCompare(b));
  }, [allProjects]);

  const stats = useMemo(() => {
    const active = allProjects.filter((project) => project.status !== "archived");
    const tasksTotal = active.reduce((sum, p) => sum + p.counts.cards + p.counts.checklist_items, 0);
    const tasksDone = active.reduce((sum, p) => sum + p.counts.cards_done + p.counts.checklist_done, 0);
    const prompts = active.reduce((sum, p) => sum + p.counts.prompts, 0);
    return { active: active.length, tasksTotal, tasksDone, prompts };
  }, [allProjects]);

  const visible = useMemo(() => {
    const list = allProjects.filter(
      (project) =>
        matchesFilter(project, filter) && (tag === "all" || project.tags.some((item) => item.toLowerCase() === tag.toLowerCase())),
    );
    return [...list].sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "progress") return b.progress - a.progress || b.updated_at.localeCompare(a.updated_at);
      return b.updated_at.localeCompare(a.updated_at);
    });
  }, [allProjects, filter, tag, sort]);

  const openCreate = () => {
    setEditing(null);
    setDialogOpen(true);
  };

  const loadSample = () => {
    sampleProject.mutate(undefined, {
      onSuccess: (data) => {
        toast.success("Sample project added");
        navigate(`/projects/${data.project.id}`);
      },
    });
  };

  const exportJson = async (project: ProjectSummary) => {
    try {
      await downloadProjectExport(project.id, "json");
      toast.success("JSON backup downloaded");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not build the export. Try again.");
    }
  };

  const importBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || importing) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("That backup is larger than 5 MB.");
      return;
    }
    setImporting(true);
    try {
      let payload: unknown;
      try {
        payload = JSON.parse(await file.text());
      } catch {
        toast.error("That file is not valid JSON.");
        return;
      }
      const data = await api.post<ImportResponse>("/api/import", payload);
      const skipped = data.skipped_files;
      toast.success(`Imported ${data.project.name}`, {
        description:
          skipped > 0
            ? `Uploaded file contents are not in a JSON backup, so ${skipped} file ${skipped === 1 ? "entry was" : "entries were"} skipped. Links and all text were imported.`
            : "Cards, prompts, ideas, checklists, inbox notes, and links are ready.",
      });
      navigate(`/projects/${data.project.id}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not import that backup.");
    } finally {
      setImporting(false);
    }
  };

  const hasProjects = allProjects.length > 0;
  const filtersActive = filter !== "active" || tag !== "all";

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[32px] font-semibold leading-tight tracking-[-0.03em] text-text sm:text-[36px]">
            Projects
          </h1>
          <p className="mt-1.5 max-w-xl text-[15px] leading-relaxed text-text-2">
            Prompts, boards, checklists, and files for everything you are building.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-label="Import JSON backup"
            onChange={(event) => void importBackup(event)}
          />
          <Button
            variant="secondary"
            size="lg"
            onClick={() => importInputRef.current?.click()}
            disabled={importing}
          >
            <Upload aria-hidden="true" />
            {importing ? "Importing…" : "Import backup"}
          </Button>
          <Button variant="primary" size="lg" onClick={openCreate} className="shadow-sm">
            <Plus aria-hidden="true" />
            New project
          </Button>
        </div>
      </div>

      {hasProjects ? (
        <div className="mt-6 grid grid-cols-3 divide-x divide-border rounded-2xl border border-border bg-surface/70">
          {[
            { label: "Active projects", value: String(stats.active) },
            {
              label: "Tasks done",
              value: stats.tasksTotal > 0 ? `${stats.tasksDone} of ${stats.tasksTotal}` : "0",
            },
            { label: "Prompts saved", value: String(stats.prompts) },
          ].map((item) => (
            <div key={item.label} className="px-4 py-3.5 sm:px-5">
              <p className="font-display text-xl font-semibold tracking-[-0.02em] text-text sm:text-2xl">{item.value}</p>
              <p className="mt-0.5 text-[11px] font-medium text-text-3 sm:text-xs">{item.label}</p>
            </div>
          ))}
        </div>
      ) : null}

      {hasProjects ? (
        <div className="mt-5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter projects by status">
            {FILTERS.map((item) => {
              const count = allProjects.filter((project) => matchesFilter(project, item.key)).length;
              const active = filter === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(item.key)}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    active
                      ? "border-transparent bg-text text-bg"
                      : "border-border bg-surface/70 text-text-2 hover:border-border-strong hover:text-text",
                  )}
                >
                  {item.label}
                  <span className={cn("font-mono text-[11px]", active ? "opacity-70" : "text-text-3")}>{count}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="md" asChild className="w-full justify-start text-text-2 sm:w-56">
              <Link to="/search">
                <Search aria-hidden="true" />
                <span className="flex-1">Search everything</span>
                <span className="hidden items-center gap-0.5 font-mono text-[10px] text-text-3 sm:flex">
                  /
                </span>
              </Link>
            </Button>
            {allTags.length > 0 ? (
              <Select value={tag} onValueChange={setTag}>
                <SelectTrigger aria-label="Filter by tag" className="w-[150px]">
                  <SelectValue placeholder="All tags" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All tags</SelectItem>
                  {allTags.map((item) => (
                    <SelectItem key={item} value={item}>
                      #{item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            <Select value={sort} onValueChange={(value) => setSort(value as SortKey)}>
              <SelectTrigger aria-label="Sort projects" className="w-[170px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="updated">Recently updated</SelectItem>
                <SelectItem value="name">Name A–Z</SelectItem>
                <SelectItem value="progress">Progress</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      ) : null}

      {isLoading ? (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-[230px] rounded-2xl" />
          ))}
        </div>
      ) : isError ? (
        <div className="mt-8">
          <EmptyState
            icon={FolderKanban}
            title="Could not load projects"
            description="The server did not answer. Check your connection and try again."
            action={
              <Button variant="primary" onClick={() => void refetch()}>
                Try again
              </Button>
            }
          />
        </div>
      ) : !hasProjects ? (
        <div className="mt-8 rounded-3xl border border-dashed border-border-strong/80 bg-surface/50 px-6 py-14 text-center sm:px-12 sm:py-16">
          <div className="mx-auto mb-5 flex size-14 items-center justify-center rounded-2xl border border-border bg-surface shadow-sm">
            <LogoMark className="size-8" />
          </div>
          <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-text">
            Your next project starts here
          </h2>
          <p className="mx-auto mt-2 max-w-md text-[15px] leading-relaxed text-text-2">
            Give an idea its own workspace: saved AI prompts, a drag-and-drop roadmap, feature ideas, checklists, and
            project files.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            <Button variant="primary" size="lg" onClick={openCreate}>
              <Plus aria-hidden="true" />
              New project
            </Button>
            <Button size="lg" onClick={loadSample} disabled={sampleProject.isPending}>
              {sampleProject.isPending ? "Adding sample…" : "Load sample project"}
            </Button>
          </div>
          <div className="mx-auto mt-8 flex max-w-lg flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-text-3">
            {FEATURES.map((feature) => (
              <span key={feature.label} className="inline-flex items-center gap-1.5">
                <feature.icon className="size-3.5" aria-hidden="true" />
                {feature.label}
              </span>
            ))}
          </div>
        </div>
      ) : visible.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            icon={FolderKanban}
            title="No projects match these filters"
            description="Try another status or clear the tag filter to see the rest of your projects."
            action={
              filtersActive ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setFilter("active");
                    setTag("all");
                  }}
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((project) => (
            <article
              key={project.id}
              className="group relative flex flex-col rounded-2xl border border-border bg-surface p-5 pl-6 transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.3)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent"
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-4 left-0 w-1 rounded-r-full"
                style={{ background: colorHex(project.color) }}
              />
              <div className="flex items-start justify-between gap-3">
                <h2 className="min-w-0 font-display text-[19px] font-semibold leading-snug tracking-[-0.02em] text-text">
                  <Link
                    to={`/projects/${project.id}`}
                    className="rounded-sm outline-none after:absolute after:inset-0 after:rounded-2xl"
                  >
                    {project.name}
                  </Link>
                </h2>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="iconSm"
                      aria-label={`Project actions for ${project.name}`}
                      className="relative z-10 -mr-1 -mt-1 shrink-0 opacity-70 transition-opacity group-hover:opacity-100 data-[state=open]:opacity-100"
                    >
                      <MoreHorizontal aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => navigate(`/projects/${project.id}`)}>
                      <FolderOpen aria-hidden="true" />
                      Open project
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => {
                        setEditing(project);
                        setDialogOpen(true);
                      }}
                    >
                      <Pencil aria-hidden="true" />
                      Edit project
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void exportJson(project)}>
                      <Download aria-hidden="true" />
                      Export as JSON
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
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
                    <DropdownMenuItem variant="danger" onSelect={() => setDeleting(project)}>
                      <Trash2 aria-hidden="true" />
                      Delete project
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <p className="mt-1.5 line-clamp-2 min-h-[2.7em] text-sm leading-relaxed text-text-2">
                {project.summary || "No summary yet."}
              </p>

              {project.tech_stack.length > 0 ? (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {project.tech_stack.slice(0, 3).map((item) => (
                    <span
                      key={item}
                      className="rounded-md border border-border/70 bg-surface-2 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-text-2"
                    >
                      {item}
                    </span>
                  ))}
                  {project.tech_stack.length > 3 ? (
                    <span className="text-[11px] text-text-3">+{project.tech_stack.length - 3}</span>
                  ) : null}
                </div>
              ) : null}

              <div className="flex-1" />

              <div className="mt-5 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-text-2">{project.progress}% complete</span>
                  <span className="text-text-3">
                    {project.counts.cards_done + project.counts.checklist_done}/
                    {project.counts.cards + project.counts.checklist_items} tasks
                  </span>
                </div>
                <Progress value={project.progress} color={colorHex(project.color)} label={`${project.name} progress`} />
              </div>

              <div className="mt-4 flex items-center justify-between gap-2">
                <StatusBadge status={project.status} />
                <span className="text-xs text-text-3">Updated {formatRelative(project.updated_at)}</span>
              </div>
            </article>
          ))}
        </div>
      )}

      <ProjectDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditing(null);
        }}
        project={editing}
        onSaved={(project) => {
          if (!editing) navigate(`/projects/${project.id}`);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={deleting ? `Delete “${deleting.name}”?` : "Delete project?"}
        description="This removes the project and everything in it: prompts, cards, checklists, files, and links. This cannot be undone."
        confirmLabel="Delete project"
        onConfirm={async () => {
          if (deleting) await deleteProject.mutateAsync(deleting.id);
        }}
      />
    </div>
  );
}
