import {
  CornerDownLeft,
  FolderKanban,
  Inbox,
  PenLine,
  Plus,
  Search,
  SunMoon,
  type LucideIcon,
} from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { matchPath, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { colorHex, type ProjectSummary } from "../../shared/types";
import { useTheme } from "../hooks/use-theme";
import { useCapture } from "../lib/mutations";
import { useProjects } from "../lib/queries";
import { getRecentProjectIds } from "../lib/recent";
import { cn, MOD_KEY } from "../lib/utils";
import { useSearchPalette } from "./SearchPalette";
import { Kbd } from "./ui/kbd";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";

interface QuickCaptureContextValue {
  openQuickCapture: (options?: { projectId?: string | null }) => void;
}

const QuickCaptureContext = createContext<QuickCaptureContextValue | null>(null);

export function useQuickCapture(): QuickCaptureContextValue {
  const context = useContext(QuickCaptureContext);
  if (!context) throw new Error("useQuickCapture must be used inside QuickCaptureProvider");
  return context;
}

interface CommandRow {
  key: string;
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  run: () => void;
}

export function QuickCaptureProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [presetProjectId, setPresetProjectId] = useState<string | null | undefined>(undefined);

  const openQuickCapture = useCallback((options?: { projectId?: string | null }) => {
    setPresetProjectId(options?.projectId);
    setOpen(true);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPresetProjectId(undefined);
        setOpen((current) => !current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <QuickCaptureContext.Provider value={{ openQuickCapture }}>
      {children}
      <QuickCaptureDialog open={open} onOpenChange={setOpen} presetProjectId={presetProjectId} />
    </QuickCaptureContext.Provider>
  );
}

function QuickCaptureDialog({
  open,
  onOpenChange,
  presetProjectId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  presetProjectId: string | null | undefined;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { cycle } = useTheme();
  const { openSearch } = useSearchPalette();
  const { data: projects = [] } = useProjects();
  const capture = useCapture();
  const inputRef = useRef<HTMLInputElement>(null);
  const skipFocusRestore = useRef(false);

  const currentProjectId = useMemo(() => {
    const match = matchPath("/projects/:projectId/*", location.pathname);
    return match?.params.projectId ?? null;
  }, [location.pathname]);

  const [text, setText] = useState("");
  const [destination, setDestination] = useState<string>("global");
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [selected, setSelected] = useState(0);

  useEffect(() => {
    if (!open) return;
    setText("");
    setSelected(0);
    setRecentIds(getRecentProjectIds());
    const nextDestination =
      presetProjectId !== undefined ? (presetProjectId ?? "global") : (currentProjectId ?? "global");
    setDestination(nextDestination);
  }, [open, presetProjectId, currentProjectId]);

  const currentProject = useMemo(
    () => projects.find((project) => project.id === currentProjectId) ?? null,
    [projects, currentProjectId],
  );

  const destinationChips = useMemo(() => {
    const seen = new Set<string>();
    const chips: Array<{ id: string; name: string; color?: string }> = [];
    if (currentProject) {
      seen.add(currentProject.id);
      chips.push({ id: currentProject.id, name: currentProject.name, color: currentProject.color });
    }
    chips.push({ id: "global", name: "Global inbox" });
    const addProject = (project: ProjectSummary | undefined) => {
      if (!project || seen.has(project.id)) return;
      if (chips.length >= 5) return;
      seen.add(project.id);
      chips.push({ id: project.id, name: project.name, color: project.color });
    };
    for (const id of recentIds) addProject(projects.find((project) => project.id === id));
    for (const project of projects) {
      if (project.status !== "archived") addProject(project);
    }
    return chips;
  }, [currentProject, projects, recentIds]);

  // Keep the destination valid if the project list changes while the dialog is open.
  useEffect(() => {
    if (!open) return;
    if (destination !== "global" && !projects.some((project) => project.id === destination)) {
      setDestination("global");
    }
  }, [open, destination, projects]);

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  const submitCapture = useCallback(() => {
    const content = text.trim();
    if (!content || capture.isPending) return;
    const destProjectId = destination === "global" ? null : destination;
    const destName = destProjectId
      ? (projects.find((project) => project.id === destProjectId)?.name ?? "the project")
      : null;
    capture.mutate(
      { project_id: destProjectId, content },
      {
        onSuccess: () => {
          toast.success(destName ? `Saved to ${destName} inbox` : "Saved to global inbox");
          setText("");
          setSelected(0);
          requestAnimationFrame(() => inputRef.current?.focus());
        },
      },
    );
  }, [capture, destination, projects, text]);

  const launchSearch = useCallback(
    (query?: string) => {
      skipFocusRestore.current = true;
      close();
      window.setTimeout(() => openSearch({ query }), 0);
    },
    [close, openSearch],
  );

  const rows = useMemo<CommandRow[]>(() => {
    const query = text.trim();
    const list: CommandRow[] = [];
    const go = (to: string, options?: { state?: unknown }) => {
      close();
      navigate(to, options);
    };

    if (query.length > 0) {
      const destName =
        destination === "global" ? "Global inbox" : (projects.find((p) => p.id === destination)?.name ?? "project inbox");
      list.push({
        key: "capture",
        icon: PenLine,
        title: `Capture to ${destName}`,
        subtitle: query.length > 72 ? `${query.slice(0, 72)}…` : query,
        run: submitCapture,
      });
      const lowered = query.toLowerCase();
      const matching = projects
        .filter((project) => project.status !== "archived")
        .filter(
          (project) =>
            project.name.toLowerCase().includes(lowered) || project.summary.toLowerCase().includes(lowered),
        )
        .sort((a, b) => Number(recentIds.includes(b.id)) - Number(recentIds.includes(a.id)))
        .slice(0, 4);
      for (const project of matching) {
        list.push({
          key: `jump-${project.id}`,
          icon: FolderKanban,
          title: `Jump to ${project.name}`,
          subtitle: project.summary || undefined,
          run: () => go(`/projects/${project.id}`),
        });
      }
      list.push({
        key: "search",
        icon: Search,
        title: `Search for “${query.length > 40 ? `${query.slice(0, 40)}…` : query}”`,
        run: () => launchSearch(query),
      });
      return list;
    }

    const recentProjects = recentIds
      .map((id) => projects.find((project) => project.id === id))
      .filter((project): project is ProjectSummary => Boolean(project));
    const rest = projects.filter((project) => !recentIds.includes(project.id));
    const jumpList = [...recentProjects, ...rest].slice(0, 5);
    for (const project of jumpList) {
      list.push({
        key: `jump-${project.id}`,
        icon: FolderKanban,
        title: project.name,
        subtitle: project.summary || undefined,
        run: () => go(`/projects/${project.id}`),
      });
    }
    list.push(
      {
        key: "new-project",
        icon: Plus,
        title: "New project",
        run: () => go("/", { state: { createProject: true } }),
      },
      {
        key: "search",
        icon: Search,
        title: "Search everything",
        run: () => launchSearch(),
      },
      {
        key: "inbox",
        icon: Inbox,
        title: "Open global inbox",
        run: () => go("/inbox"),
      },
      {
        key: "theme",
        icon: SunMoon,
        title: "Switch theme",
        run: () => {
          cycle();
          close();
        },
      },
    );
    return list;
  }, [text, destination, projects, recentIds, submitCapture, close, navigate, cycle, launchSearch]);

  useEffect(() => {
    setSelected(0);
  }, [text, destination]);

  useEffect(() => {
    if (selected >= rows.length) setSelected(Math.max(0, rows.length - 1));
  }, [rows.length, selected]);

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelected((index) => Math.min(rows.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelected((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      rows[selected]?.run();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        placement="top"
        size="md"
        showClose={false}
        className="gap-0 rounded-3xl border-border/70 p-0 shadow-2xl shadow-black/20 sm:p-0"
        onCloseAutoFocus={(event) => {
          if (skipFocusRestore.current) {
            skipFocusRestore.current = false;
            event.preventDefault();
          }
        }}
      >
        <DialogTitle className="sr-only">Quick capture</DialogTitle>
        <DialogDescription className="sr-only">
          Capture a thought into an inbox, or jump to a project. Press {MOD_KEY} K from any page.
        </DialogDescription>

        <div className="flex items-center gap-3 border-b border-border px-4 py-3.5 sm:px-5">
          <PenLine className="size-[18px] shrink-0 text-brand-strong" aria-hidden="true" />
          <input
            ref={inputRef}
            autoFocus
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="Capture a thought, or jump to a project…"
            aria-label="Quick capture text"
            className="h-7 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground sm:text-[15px]"
          />
          <Kbd className="hidden sm:inline-flex">Esc</Kbd>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 py-2.5 sm:px-5">
          <span className="mr-1 text-xs text-muted-foreground">Save to</span>
          {destinationChips.map((chip) => {
            const active = destination === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                onClick={() => setDestination(chip.id)}
                className={cn(
                  "inline-flex h-7 max-w-[180px] items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                  active
                    ? "border-primary/60 bg-brand-soft text-brand-strong"
                    : "border-border text-muted-foreground hover:border-input hover:text-foreground",
                )}
              >
                {chip.color ? (
                  <span
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ background: colorHex(chip.color) }}
                    aria-hidden="true"
                  />
                ) : (
                  <Inbox className="size-3 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">{chip.name}</span>
              </button>
            );
          })}
        </div>

        <div className="max-h-[44dvh] overflow-y-auto p-2" role="listbox" aria-label="Quick capture actions">
          {rows.map((row, index) => {
            const Icon = row.icon;
            const active = index === selected;
            return (
              <button
                key={row.key}
                type="button"
                role="option"
                aria-selected={active}
                onMouseMove={() => {
                  if (selected !== index) setSelected(index);
                }}
                onClick={row.run}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                  active ? "bg-muted" : "bg-transparent",
                )}
              >
                <span
                  className={cn(
                    "inline-flex size-8 shrink-0 items-center justify-center rounded-lg border transition-colors duration-150",
                    active
                      ? "border-primary/40 bg-brand-soft text-brand-strong"
                      : "border-border bg-card text-muted-foreground",
                  )}
                >
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">{row.title}</span>
                  {row.subtitle ? (
                    <span className="block truncate text-xs text-muted-foreground">{row.subtitle}</span>
                  ) : null}
                </span>
                <CornerDownLeft
                  className={cn(
                    "size-3.5 shrink-0 text-muted-foreground transition-opacity duration-150",
                    active ? "opacity-100" : "opacity-0",
                  )}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>

        <div className="hidden items-center justify-between gap-2 border-t border-border bg-muted/25 px-5 py-2.5 text-[11px] text-muted-foreground sm:flex">
          <span className="inline-flex items-center gap-1">
            <Kbd className="h-[18px] min-w-[18px] px-1">↑</Kbd>
            <Kbd className="h-[18px] min-w-[18px] px-1">↓</Kbd>
            <span className="ml-0.5">move</span>
            <Kbd className="ml-2 h-[18px] min-w-[18px] px-1">↵</Kbd>
            <span className="ml-0.5">choose</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <Kbd className="h-[18px] min-w-[18px] px-1">{MOD_KEY}</Kbd>
            <Kbd className="h-[18px] min-w-[18px] px-1">K</Kbd>
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
