import {
  CornerDownLeft,
  FolderKanban,
  Inbox,
  Lightbulb,
  ListChecks,
  MessageSquareCode,
  Search,
  SquareKanban,
  X,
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
import { useNavigate } from "react-router-dom";
import { colorHex, type SearchResult, type SearchResultType } from "../../shared/types";
import { useDebouncedValue } from "../hooks/use-debounced-value";
import { useProjects, useSearch } from "../lib/queries";
import { cn, formatRelative } from "../lib/utils";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { Kbd } from "./ui/kbd";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Skeleton } from "./ui/skeleton";
import { Spinner } from "./ui/spinner";

interface SearchPaletteOptions {
  query?: string;
  projectId?: string;
}

interface SearchPaletteContextValue {
  openSearch: (options?: SearchPaletteOptions) => void;
}

const SearchPaletteContext = createContext<SearchPaletteContextValue | null>(null);

export function useSearchPalette(): SearchPaletteContextValue {
  const context = useContext(SearchPaletteContext);
  if (!context) throw new Error("useSearchPalette must be used inside SearchPaletteProvider");
  return context;
}

const TYPE_META: Record<SearchResultType, { label: string; icon: LucideIcon }> = {
  project: { label: "Projects", icon: FolderKanban },
  prompt: { label: "Prompts", icon: MessageSquareCode },
  idea: { label: "Ideas", icon: Lightbulb },
  card: { label: "Board cards", icon: SquareKanban },
  checklist: { label: "Tasks", icon: ListChecks },
  inbox: { label: "Inbox notes", icon: Inbox },
};

const TYPE_ORDER: SearchResultType[] = ["project", "prompt", "idea", "card", "checklist", "inbox"];

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function Highlight({ text, query }: { text: string; query: string }) {
  const needle = query.trim();
  if (!needle) return <>{text}</>;
  const lowerText = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  let index = lowerText.indexOf(lowerNeedle, cursor);
  let key = 0;
  while (index >= 0) {
    if (index > cursor) parts.push(text.slice(cursor, index));
    parts.push(
      <mark key={key} className="rounded-sm bg-brand-soft px-0.5 text-foreground">
        {text.slice(index, index + needle.length)}
      </mark>,
    );
    key += 1;
    cursor = index + needle.length;
    index = lowerText.indexOf(lowerNeedle, cursor);
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
}

function resultPath(result: SearchResult): string {
  if (!result.project_id) return "/inbox";
  const base = `/projects/${result.project_id}`;
  switch (result.type) {
    case "project":
      return base;
    case "prompt":
      return `${base}/prompts?prompt=${result.id}`;
    case "card":
      return `${base}/roadmap?card=${result.id}`;
    case "idea":
      return `${base}/ideas?idea=${result.id}`;
    case "checklist":
      return `${base}/checklists`;
    case "inbox":
      return `${base}/inbox`;
    default:
      return base;
  }
}

interface Preset {
  query: string;
  projectId: string;
  session: number;
}

export function SearchPaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<Preset>({ query: "", projectId: "", session: 0 });

  const openSearch = useCallback((options?: SearchPaletteOptions) => {
    setPreset((current) => ({
      query: options?.query ?? "",
      projectId: options?.projectId ?? "",
      session: current.session + 1,
    }));
    setOpen(true);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;
      if (document.querySelector('[data-slot="dialog-content"], [data-slot="alert-dialog-content"]')) return;
      event.preventDefault();
      openSearch();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openSearch]);

  return (
    <SearchPaletteContext.Provider value={{ openSearch }}>
      {children}
      <SearchPaletteDialog open={open} onOpenChange={setOpen} preset={preset} />
    </SearchPaletteContext.Provider>
  );
}

function SearchPaletteDialog({
  open,
  onOpenChange,
  preset,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preset: Preset;
}) {
  const navigate = useNavigate();
  const { data: projects = [] } = useProjects();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [input, setInput] = useState(preset.query);
  const [scope, setScope] = useState(preset.projectId || "all");
  const [tag, setTag] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const debouncedInput = useDebouncedValue(input, 180);
  const trimmedInput = input.trim();
  const query = debouncedInput.trim();
  const showResults = trimmedInput.length > 0;
  const search = useSearch(query, scope === "all" ? "" : scope, tag);
  const results = query ? (search.data?.results ?? []) : [];
  const tags = query ? (search.data?.tags ?? []) : [];
  const settling = search.isFetching || query !== trimmedInput;
  const loading = showResults && (search.isLoading || (results.length === 0 && settling));

  const flat = useMemo(
    () => TYPE_ORDER.flatMap((type) => results.filter((result) => result.type === type)),
    [results],
  );
  const indexByKey = useMemo(
    () => new Map(flat.map((result, index) => [`${result.type}-${result.id}`, index])),
    [flat],
  );
  const groups = useMemo(
    () =>
      TYPE_ORDER.map((type) => ({ type, items: flat.filter((result) => result.type === type) })).filter(
        (group) => group.items.length > 0,
      ),
    [flat],
  );
  const activeResult = flat[activeIndex];

  // Reset the palette each time it opens.
  useEffect(() => {
    if (!open) return;
    setInput(preset.query);
    setScope(preset.projectId || "all");
    setTag("");
    setActiveIndex(0);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open, preset.session, preset.query, preset.projectId]);

  // A new query or project starts with no tag filter.
  useEffect(() => {
    setTag("");
  }, [query, scope]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, scope, tag]);

  useEffect(() => {
    if (flat.length === 0) {
      if (activeIndex !== 0) setActiveIndex(0);
    } else if (activeIndex >= flat.length) {
      setActiveIndex(flat.length - 1);
    }
  }, [flat.length, activeIndex]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  const focusInput = () => {
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const selectResult = (result: SearchResult) => {
    onOpenChange(false);
    navigate(resultPath(result));
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (flat.length > 0) setActiveIndex((index) => (index + 1) % flat.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (flat.length > 0) setActiveIndex((index) => (index - 1 + flat.length) % flat.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (activeResult) selectResult(activeResult);
    }
  };

  const clearInput = () => {
    setInput("");
    setTag("");
    focusInput();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        placement="top"
        size="lg"
        showClose={false}
        overlayClassName="bg-black/35 backdrop-blur-md dark:bg-black/60"
        className="dp-search-panel top-[7vh] flex max-h-[84dvh] flex-col gap-0 overflow-hidden rounded-[26px] border-border/70 bg-card p-0 shadow-2xl shadow-black/25 sm:top-[10vh] sm:max-w-[680px] sm:rounded-[30px] sm:p-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">
          Search projects, prompts, ideas, board cards, checklist tasks, and inbox notes.
        </DialogDescription>

        <div className="p-3 pb-0 sm:p-4 sm:pb-0">
          <div className="flex h-12 items-center gap-2.5 rounded-full border border-border bg-muted/50 pr-2.5 pl-4 transition-[border-color,box-shadow,background-color] duration-200 focus-within:border-ring focus-within:bg-card focus-within:ring-[3px] focus-within:ring-ring/25 sm:h-[52px]">
            <Search className="size-[18px] shrink-0 text-brand-strong" aria-hidden="true" />
            <input
              ref={inputRef}
              role="combobox"
              aria-expanded={showResults}
              aria-controls="search-palette-results"
              aria-autocomplete="list"
              aria-activedescendant={activeResult ? `search-option-${activeIndex}` : undefined}
              aria-label="Search"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder="Search everything…"
              autoComplete="off"
              spellCheck={false}
              className="h-full min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground sm:text-[17px]"
            />
            {showResults && settling ? (
              <Spinner className="size-4 shrink-0 text-muted-foreground" />
            ) : null}
            {input ? (
              <button
                type="button"
                onClick={clearInput}
                aria-label="Clear search"
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            ) : null}
            <Kbd className="hidden sm:inline-flex">Esc</Kbd>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 px-4 pt-3 pb-2 sm:flex-nowrap sm:items-start sm:px-5">
          <Select
            value={scope}
            onValueChange={(value) => {
              setScope(value);
              focusInput();
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label="Project scope"
              className="h-7 w-auto max-w-[170px] shrink-0 gap-1.5 rounded-full border-border bg-card px-2.5 text-xs shadow-none"
            >
              <SelectValue placeholder="All projects" />
            </SelectTrigger>
            <SelectContent className="z-[70]">
              <SelectItem value="all">All projects</SelectItem>
              {projects.map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  {project.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {showResults && tags.length > 0 ? (
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 sm:pt-0.5" role="group" aria-label="Filter by tag">
              {tags.map((item) => {
                const active = tag.toLowerCase() === item.toLowerCase();
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setTag(active ? "" : item);
                      focusInput();
                    }}
                    className={cn(
                      "inline-flex h-6 shrink-0 items-center rounded-full border px-2 text-[11px] font-medium transition-colors duration-150 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                      active
                        ? "border-primary/60 bg-brand-soft text-brand-strong"
                        : "border-border bg-card text-muted-foreground hover:border-input hover:text-foreground",
                    )}
                  >
                    #{item}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex-1" />
          )}
        </div>

        <div
          ref={listRef}
          id="search-palette-results"
          role="listbox"
          aria-label="Search results"
          className="max-h-[min(56dvh,520px)] min-h-0 overflow-y-auto overscroll-contain px-2 pb-2"
        >
          {!showResults ? (
            <div className="flex flex-col items-center px-6 pt-8 pb-10 text-center">
              <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong">
                <Search className="size-5" aria-hidden="true" />
              </span>
              <p className="mt-3 text-sm font-medium text-foreground">Search across every project</p>
              <p className="mt-1 text-[13px] text-muted-foreground">
                Prompts, board cards, ideas, tasks, and notes.
              </p>
            </div>
          ) : loading ? (
            <div className="space-y-2 p-2" aria-hidden="true">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="flex items-center gap-3 px-1 py-1">
                  <Skeleton className="size-8 rounded-lg" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-3.5 w-2/5 rounded-full" />
                    <Skeleton className="h-3 w-3/5 rounded-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : search.isError ? (
            <div className="flex flex-col items-center px-6 pt-8 pb-10 text-center">
              <p className="text-sm font-medium text-foreground">Search failed</p>
              <p className="mt-1 text-[13px] text-muted-foreground">
                {search.error instanceof Error ? search.error.message : "Try again in a moment."}
              </p>
              <Button variant="outline" size="sm" className="mt-4" onClick={() => void search.refetch()}>
                Try again
              </Button>
            </div>
          ) : results.length === 0 ? (
            <div className="flex flex-col items-center px-6 pt-8 pb-10 text-center">
              <p className="text-sm font-medium text-foreground">No matches for “{trimmedInput}”</p>
              <p className="mt-1 text-[13px] text-muted-foreground">
                {scope !== "all" || tag ? "Try all projects or clear the tag filter." : "Try a shorter word."}
              </p>
              {scope !== "all" || tag ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={() => {
                    setScope("all");
                    setTag("");
                    focusInput();
                  }}
                >
                  Search everywhere
                </Button>
              ) : null}
            </div>
          ) : (
            groups.map((group) => {
              const meta = TYPE_META[group.type];
              return (
                <section key={group.type} aria-label={meta.label} className="pt-1">
                  <h2 className="px-2.5 pt-2 pb-1 text-xs font-medium text-muted-foreground">{meta.label}</h2>
                  {group.items.map((result) => {
                    const index = indexByKey.get(`${result.type}-${result.id}`) ?? 0;
                    const active = index === activeIndex;
                    const Icon = meta.icon;
                    return (
                      <button
                        key={`${result.type}-${result.id}`}
                        id={`search-option-${index}`}
                        data-index={index}
                        type="button"
                        role="option"
                        aria-selected={active}
                        tabIndex={-1}
                        onMouseMove={() => {
                          if (activeIndex !== index) setActiveIndex(index);
                        }}
                        onClick={() => selectResult(result)}
                        className={cn(
                          "group/result flex w-full items-start gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors duration-100 focus-visible:outline-none",
                          active ? "bg-muted" : "hover:bg-muted/60",
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg border transition-colors duration-150",
                            active
                              ? "border-primary/40 bg-brand-soft text-brand-strong"
                              : "border-border bg-card text-muted-foreground",
                          )}
                        >
                          <Icon className="size-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-foreground">
                            <Highlight text={result.title} query={query} />
                          </span>
                          {result.snippet ? (
                            <span className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                              <Highlight text={result.snippet} query={query} />
                            </span>
                          ) : null}
                        </span>
                        <span className="hidden shrink-0 flex-col items-end gap-1 pt-0.5 sm:flex">
                          <span className="inline-flex max-w-[150px] items-center gap-1.5 text-xs text-muted-foreground">
                            <span
                              className="size-2 shrink-0 rounded-full"
                              style={{ background: colorHex(result.project_color) }}
                              aria-hidden="true"
                            />
                            <span className="truncate">{result.project_name}</span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            {result.meta ? (
                              <Badge variant="neutral" className="h-4 px-1.5 text-[10px] font-medium">
                                {result.meta}
                              </Badge>
                            ) : null}
                            <span className="text-[11px] text-muted-foreground">
                              {formatRelative(result.updated_at)}
                            </span>
                          </span>
                        </span>
                        <CornerDownLeft
                          className={cn(
                            "mt-1 hidden size-3.5 shrink-0 text-muted-foreground transition-opacity duration-150 sm:block",
                            active ? "opacity-100" : "opacity-0",
                          )}
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </section>
              );
            })
          )}
        </div>

        <div className="hidden items-center justify-between gap-3 border-t border-border/70 bg-muted/25 px-5 py-2.5 text-[11px] text-muted-foreground sm:flex">
          <span className="inline-flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <Kbd className="h-[18px] min-w-[18px] px-1">↑</Kbd>
              <Kbd className="h-[18px] min-w-[18px] px-1">↓</Kbd>
              <span className="ml-0.5">move</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd className="h-[18px] min-w-[18px] px-1">↵</Kbd>
              <span className="ml-0.5">open</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd className="h-[18px] min-w-[24px] px-1">esc</Kbd>
              <span className="ml-0.5">close</span>
            </span>
          </span>
          <span className="truncate tabular-nums">
            {showResults && !loading && results.length > 0
              ? `${results.length} ${results.length === 1 ? "result" : "results"}`
              : ""}
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
