import {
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
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { colorHex, type SearchResult, type SearchResultType } from "../../shared/types";
import { Badge } from "../components/ui/badge";
import { Skeleton } from "../components/ui/skeleton";
import { Button } from "../components/ui/button";
import { EmptyState } from "../components/ui/empty-state";
import { Input } from "../components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { useDebouncedValue, useDocumentTitle } from "../hooks/use-debounced-value";
import { useProjects, useSearch } from "../lib/queries";
import { cn, formatRelative } from "../lib/utils";

const TYPE_META: Record<SearchResultType, { label: string; icon: LucideIcon }> = {
  project: { label: "Projects", icon: FolderKanban },
  prompt: { label: "Prompts", icon: MessageSquareCode },
  idea: { label: "Feature ideas", icon: Lightbulb },
  card: { label: "Board cards", icon: SquareKanban },
  checklist: { label: "Checklist tasks", icon: ListChecks },
  inbox: { label: "Inbox notes", icon: Inbox },
};

const TYPE_ORDER: SearchResultType[] = ["project", "prompt", "idea", "card", "checklist", "inbox"];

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

export function SearchPage() {
  useDocumentTitle("Search");
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: projects = [] } = useProjects();

  const query = searchParams.get("q") ?? "";
  const scope = searchParams.get("project_id") ?? "all";
  const tag = searchParams.get("tag") ?? "";

  const [input, setInput] = useState(query);
  const debouncedInput = useDebouncedValue(input, 250);

  // Pull external URL changes (for example from quick capture) into the input.
  useEffect(() => {
    setInput((current) => (current.trim() === query ? current : query));
  }, [query]);

  // Push the debounced input into the URL.
  useEffect(() => {
    const next = debouncedInput.trim();
    if (next === query) return;
    const params = new URLSearchParams(searchParams);
    if (next) params.set("q", next);
    else params.delete("q");
    params.delete("tag");
    setSearchParams(params, { replace: true });
  }, [debouncedInput, query, searchParams, setSearchParams]);

  const scopedProjectId = scope === "all" ? "" : scope;
  const search = useSearch(query, scopedProjectId, tag);
  const results = search.data?.results ?? [];
  const tags = search.data?.tags ?? [];
  const trimmedQuery = query.trim();

  const grouped = useMemo(() => {
    const groups = new Map<SearchResultType, SearchResult[]>();
    for (const result of results) {
      const list = groups.get(result.type) ?? [];
      list.push(result);
      groups.set(result.type, list);
    }
    return TYPE_ORDER.filter((type) => (groups.get(type)?.length ?? 0) > 0).map((type) => ({
      type,
      items: groups.get(type) ?? [],
    }));
  }, [results]);

  const updateParam = (key: string, value: string | null) => {
    const params = new URLSearchParams(searchParams);
    if (value) params.set(key, value);
    else params.delete(key);
    if (key === "project_id" || key === "q") params.delete("tag");
    setSearchParams(params, { replace: true });
  };

  const clearInput = () => {
    setInput("");
    const params = new URLSearchParams(searchParams);
    params.delete("q");
    params.delete("tag");
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="font-display text-[32px] font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-[36px]">
        Search
      </h1>
      <p className="mt-1.5 max-w-xl text-[15px] leading-relaxed text-foreground/75">
        Look across prompts, ideas, board cards, checklist tasks, and inbox notes in every project.
      </p>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            autoFocus={!query}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Search for a prompt, idea, task…"
            aria-label="Search query"
            className="h-11 rounded-lg bg-card pr-11 pl-11 text-[15px] shadow-xs"
          />
          {input ? (
            <button
              type="button"
              onClick={clearInput}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <Select value={scope} onValueChange={(value) => updateParam("project_id", value === "all" ? null : value)}>
          <SelectTrigger aria-label="Project scope" className="h-11 w-full rounded-lg bg-card sm:w-[210px]">
            <SelectValue placeholder="All projects" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All projects</SelectItem>
            {projects.map((project) => (
              <SelectItem key={project.id} value={project.id}>
                {project.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {trimmedQuery && tags.length > 0 ? (
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by tag">
          <span className="mr-1 text-xs text-muted-foreground">Tag</span>
          <button
            type="button"
            aria-pressed={!tag}
            onClick={() => updateParam("tag", null)}
            className={cn(
              "inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
              !tag ? "border-transparent bg-foreground text-background" : "border-border bg-card text-foreground/75 hover:border-input hover:text-foreground",
            )}
          >
            Any
          </button>
          {tags.map((item) => {
            const active = tag.toLowerCase() === item.toLowerCase();
            return (
              <button
                key={item}
                type="button"
                aria-pressed={active}
                onClick={() => updateParam("tag", active ? null : item)}
                className={cn(
                  "inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                  active ? "border-primary/70 bg-brand-soft text-brand-strong" : "border-border bg-card text-foreground/75 hover:border-input hover:text-foreground",
                )}
              >
                #{item}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="mt-7">
        {!trimmedQuery ? (
          <EmptyState
            icon={Search}
            title="Search everything"
            description="Type a word above to look across every project. Press / on any page to jump here."
          />
        ) : search.isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-20 rounded-xl" />
            ))}
          </div>
        ) : search.isError ? (
          <EmptyState
            icon={Search}
            title="Search failed"
            description={search.error instanceof Error ? search.error.message : "Try again in a moment."}
            action={
              <Button variant="primary" onClick={() => void search.refetch()}>
                Try again
              </Button>
            }
          />
        ) : results.length === 0 ? (
          <EmptyState
            icon={Search}
            title={`No matches for “${trimmedQuery}”`}
            description="Try a shorter word, check the spelling, or look in all projects."
            action={
              scope !== "all" ? (
                <Button variant="secondary" onClick={() => updateParam("project_id", null)}>
                  Search all projects
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-7">
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {results.length} {results.length === 1 ? "result" : "results"} for “{trimmedQuery}”
              {tag ? ` tagged #${tag}` : ""}
            </p>
            {grouped.map((group) => {
              const meta = TYPE_META[group.type];
              const Icon = meta.icon;
              return (
                <section key={group.type} aria-label={meta.label}>
                  <div className="mb-2.5 flex items-center justify-between">
                    <h2 className="text-[13px] font-medium text-foreground/75">{meta.label}</h2>
                    <span className="font-mono text-xs text-muted-foreground">{group.items.length}</span>
                  </div>
                  <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                    {group.items.map((result) => (
                      <li key={`${result.type}-${result.id}`}>
                        <button
                          type="button"
                          onClick={() => navigate(resultPath(result))}
                          className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        >
                          <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-foreground/75">
                            <Icon className="size-4" aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-foreground">
                              <Highlight text={result.title} query={trimmedQuery} />
                            </span>
                            {result.snippet ? (
                              <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-foreground/75">
                                <Highlight text={result.snippet} query={trimmedQuery} />
                              </span>
                            ) : null}
                          </span>
                          <span className="hidden shrink-0 flex-col items-end gap-1 sm:flex">
                            <span className="inline-flex items-center gap-1.5 text-xs text-foreground/75">
                              <span
                                className="size-2 rounded-full"
                                style={{ background: colorHex(result.project_color) }}
                                aria-hidden="true"
                              />
                              {result.project_name}
                            </span>
                            <span className="flex items-center gap-1.5">
                              {result.meta ? <Badge variant="neutral">{result.meta}</Badge> : null}
                              <span className="text-[11px] text-muted-foreground">{formatRelative(result.updated_at)}</span>
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
