import { ArrowUpRight, Lightbulb, Plus, SquareKanban } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  IDEA_STATUS_LABELS,
  PRIORITIES,
  PRIORITY_LABELS,
  type Idea,
  type IdeaStatus,
  type Priority,
} from "../../../shared/types";
import { IdeaDialog } from "../../components/project/IdeaDialog";
import { Badge, type BadgeProps } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { EmptyState } from "../../components/ui/empty-state";
import { Segmented } from "../../components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../components/ui/select";
import { SimpleTooltip } from "../../components/ui/tooltip";
import { usePromoteIdea } from "../../lib/mutations";
import { cn, formatRelative, stripMarkdown } from "../../lib/utils";
import { useProjectWorkspace } from "./useProjectWorkspace";

const PRIORITY_ORDER: Record<Priority, number> = { must: 0, nice: 1, later: 2 };

const PRIORITY_VARIANT: Record<Priority, BadgeProps["variant"]> = {
  must: "accent",
  nice: "info",
  later: "neutral",
};

const STATUS_VARIANT: Record<IdeaStatus, BadgeProps["variant"]> = {
  open: "outline",
  promoted: "info",
  done: "success",
  dropped: "neutral",
};

type StatusFilter = "all" | IdeaStatus;

export function IdeasTab() {
  const ws = useProjectWorkspace();
  const projectId = ws.project.id;
  const navigate = useNavigate();
  const promote = usePromoteIdea(projectId);
  const [searchParams, setSearchParams] = useSearchParams();
  const ideaParam = searchParams.get("idea");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [priorityFilter, setPriorityFilter] = useState<"all" | Priority>("all");
  const [createOpen, setCreateOpen] = useState(false);

  const activeIdea = useMemo(
    () => (ideaParam ? ws.ideas.find((idea) => idea.id === ideaParam) ?? null : null),
    [ideaParam, ws.ideas],
  );

  const setIdeaParam = (id: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (id) next.set("idea", id);
    else next.delete("idea");
    setSearchParams(next, { replace: true });
  };

  // Remove a deep-link parameter that points to an idea that no longer exists.
  useEffect(() => {
    if (!ideaParam) return;
    if (!ws.ideas.some((idea) => idea.id === ideaParam)) {
      const next = new URLSearchParams(searchParams);
      next.delete("idea");
      setSearchParams(next, { replace: true });
    }
  }, [ideaParam, ws.ideas, searchParams, setSearchParams]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = { all: ws.ideas.length, open: 0, promoted: 0, done: 0, dropped: 0 };
    for (const idea of ws.ideas) counts[idea.status] += 1;
    return counts;
  }, [ws.ideas]);

  const filtered = useMemo(() => {
    return ws.ideas
      .filter((idea) => (statusFilter === "all" ? true : idea.status === statusFilter))
      .filter((idea) => (priorityFilter === "all" ? true : idea.priority === priorityFilter))
      .sort(
        (a, b) =>
          PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.updated_at.localeCompare(a.updated_at),
      );
  }, [ws.ideas, statusFilter, priorityFilter]);

  const filtersActive = statusFilter !== "all" || priorityFilter !== "all";

  const promoteIdea = (idea: Idea) => {
    promote.mutate(
      { idea },
      {
        onSuccess: (data) => {
          toast.success(`Promoted to ${data.column_name}`, {
            action: data.card
              ? {
                  label: "View",
                  onClick: () => navigate(`/projects/${projectId}/roadmap?card=${data.card.id}`),
                }
              : undefined,
          });
        },
      },
    );
  };

  const dialogOpen = createOpen || Boolean(ideaParam);

  return (
    <div>
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="overflow-x-auto pb-0.5">
            <Segmented
              ariaLabel="Filter ideas by status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: "all", label: `All ${statusCounts.all}` },
                { value: "open", label: `Open ${statusCounts.open}` },
                { value: "promoted", label: `On the board ${statusCounts.promoted}` },
                { value: "done", label: `Done ${statusCounts.done}` },
                { value: "dropped", label: `Dropped ${statusCounts.dropped}` },
              ]}
            />
          </div>
          <Select value={priorityFilter} onValueChange={(value) => setPriorityFilter(value as "all" | Priority)}>
            <SelectTrigger aria-label="Filter ideas by priority" className="h-9 w-full sm:w-[170px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All priorities</SelectItem>
              {PRIORITIES.map((value) => (
                <SelectItem key={value} value={value}>
                  {PRIORITY_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button variant="primary" className="self-start xl:self-auto" onClick={() => setCreateOpen(true)}>
          <Plus aria-hidden="true" />
          New idea
        </Button>
      </div>

      {ws.ideas.length === 0 ? (
        <div className="mt-5">
          <EmptyState
            icon={Lightbulb}
            title="Park your feature ideas"
            description="Collect what could be next, rate priority and effort, and send the keepers to your board with one click."
            action={
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                <Plus aria-hidden="true" />
                New idea
              </Button>
            }
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-5">
          <EmptyState
            compact
            icon={Lightbulb}
            title="No ideas match these filters"
            description="Try another status or priority."
            action={
              filtersActive ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setStatusFilter("all");
                    setPriorityFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((idea) => {
            const preview = stripMarkdown(idea.description_md);
            const linkedCard = idea.promoted_card_id
              ? ws.cards.find((card) => card.id === idea.promoted_card_id)
              : undefined;
            return (
              <article
                key={idea.id}
                className={cn(
                  "group relative flex flex-col rounded-2xl border border-border bg-surface p-4 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-[0_12px_30px_-18px_rgba(0,0,0,0.3)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent",
                  idea.status === "dropped" && "opacity-75",
                )}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={PRIORITY_VARIANT[idea.priority]}>{PRIORITY_LABELS[idea.priority]}</Badge>
                  <Badge variant="outline">Effort {idea.effort}</Badge>
                  <Badge variant={STATUS_VARIANT[idea.status]} className="ml-auto">
                    {IDEA_STATUS_LABELS[idea.status]}
                  </Badge>
                </div>

                <h3
                  className={cn(
                    "mt-2.5 font-display text-[17px] font-semibold leading-snug tracking-[-0.015em] text-text",
                    idea.status === "dropped" && "line-through decoration-text-3/70",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setIdeaParam(idea.id)}
                    className="rounded-sm text-left outline-none after:absolute after:inset-0 after:rounded-2xl"
                  >
                    {idea.title}
                  </button>
                </h3>

                {preview ? (
                  <p className="mt-1.5 line-clamp-3 text-[13px] leading-relaxed text-text-2">{preview}</p>
                ) : (
                  <p className="mt-1.5 text-[13px] italic leading-relaxed text-text-3">No notes yet.</p>
                )}

                <div className="mt-4 flex flex-1 items-end justify-between gap-2">
                  <span className="text-xs text-text-3">Updated {formatRelative(idea.updated_at)}</span>
                  <div className="relative z-10 flex items-center gap-1.5">
                    {idea.promoted_card_id && linkedCard ? (
                      <SimpleTooltip label="Open the board card" side="top">
                        <Button
                          variant="subtle"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => navigate(`/projects/${projectId}/roadmap?card=${linkedCard.id}`)}
                        >
                          <SquareKanban aria-hidden="true" />
                          On board
                        </Button>
                      </SimpleTooltip>
                    ) : idea.status === "open" || idea.status === "dropped" ? (
                      <SimpleTooltip label="Turn into a board card" side="top">
                        <Button
                          variant="secondary"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => promoteIdea(idea)}
                          disabled={promote.isPending}
                        >
                          <ArrowUpRight aria-hidden="true" />
                          Promote
                        </Button>
                      </SimpleTooltip>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <IdeaDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setCreateOpen(false);
            setIdeaParam(null);
          }
        }}
        workspace={ws}
        idea={activeIdea}
      />
    </div>
  );
}
