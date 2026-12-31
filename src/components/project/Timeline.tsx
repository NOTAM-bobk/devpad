import {
  ArrowDown,
  ArrowUp,
  CalendarRange,
  Check,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import type { KanbanCard, Milestone, Workspace } from "../../../shared/types";
import { useDeleteMilestone, useReorderMilestones } from "../../lib/workspace-mutations";
import { cn, dayToMs, formatDay, msToDay, todayIso } from "../../lib/utils";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { EmptyState } from "../ui/empty-state";
import { Progress } from "../ui/progress";
import { SimpleTooltip } from "../ui/tooltip";
import { MilestoneDialog } from "./MilestoneDialog";

const DAY_MS = 86_400_000;

interface TimelineProps {
  workspace: Workspace;
  onOpenCard: (card: KanbanCard) => void;
}

export function Timeline({ workspace, onOpenCard }: TimelineProps) {
  const projectId = workspace.project.id;
  const reorderMilestones = useReorderMilestones(projectId);
  const deleteMilestone = useDeleteMilestone(projectId);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Milestone | null>(null);
  const [deleting, setDeleting] = useState<Milestone | null>(null);

  const milestones = useMemo(
    () =>
      [...workspace.milestones].sort(
        (a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at),
      ),
    [workspace.milestones],
  );

  const doneColumnIds = useMemo(
    () => new Set(workspace.columns.filter((column) => column.is_done).map((column) => column.id)),
    [workspace.columns],
  );

  const milestoneIds = useMemo(() => new Set(milestones.map((milestone) => milestone.id)), [milestones]);

  const unassigned = useMemo(
    () => workspace.cards.filter((card) => !card.milestone_id || !milestoneIds.has(card.milestone_id)),
    [workspace.cards, milestoneIds],
  );

  const range = useMemo(() => {
    let start = Infinity;
    let end = -Infinity;
    for (const milestone of milestones) {
      for (const day of [milestone.start_date, milestone.target_date]) {
        if (!day) continue;
        const ms = dayToMs(day);
        if (Number.isNaN(ms)) continue;
        start = Math.min(start, ms);
        end = Math.max(end, ms);
      }
    }
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
    if (end <= start) end = start + DAY_MS;
    return { start, end, span: end - start };
  }, [milestones]);

  const todayMs = dayToMs(todayIso());

  const openCreate = () => {
    setEditing(null);
    setDialogOpen(true);
  };

  const openEdit = (milestone: Milestone) => {
    setEditing(milestone);
    setDialogOpen(true);
  };

  const moveBy = (index: number, offset: number) => {
    const target = index + offset;
    if (target < 0 || target >= milestones.length) return;
    const next = [...milestones];
    [next[index], next[target]] = [next[target], next[index]];
    reorderMilestones.mutate({ ids: next.map((milestone) => milestone.id) });
  };

  const deletingCardCount = deleting
    ? workspace.cards.filter((card) => card.milestone_id === deleting.id).length
    : 0;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-foreground/75">
          {milestones.length === 0 ? (
            "No milestones yet"
          ) : (
            <>
              <span className="font-medium text-foreground">{milestones.length}</span>{" "}
              {milestones.length === 1 ? "milestone" : "milestones"}
              {range ? (
                <>
                  {" "}
                  · <span className="text-muted-foreground">{formatDay(msToDay(range.start))} → {formatDay(msToDay(range.end))}</span>
                </>
              ) : null}
            </>
          )}
        </p>
        <Button variant="primary" onClick={openCreate}>
          <Plus aria-hidden="true" />
          Add milestone
        </Button>
      </div>

      {milestones.length === 0 ? (
        <div className="mt-5">
          <EmptyState
            icon={CalendarRange}
            title="Map the road to launch"
            description="Add milestones for phases like Prototype, Private beta, or v1.0. Give them dates to see them on a timeline, then assign board cards to track progress."
            action={
              <Button variant="primary" onClick={openCreate}>
                <Plus aria-hidden="true" />
                Add milestone
              </Button>
            }
          />
        </div>
      ) : (
        <div className="mt-5">
          {milestones.map((milestone, index) => {
            const cards = workspace.cards
              .filter((card) => card.milestone_id === milestone.id)
              .sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
            const done = cards.filter((card) => doneColumnIds.has(card.column_id)).length;
            const percent = cards.length === 0 ? 0 : Math.round((done / cards.length) * 100);
            const dates =
              milestone.start_date && milestone.target_date
                ? `${formatDay(milestone.start_date)} → ${formatDay(milestone.target_date)}`
                : milestone.target_date
                  ? `Target ${formatDay(milestone.target_date)}`
                  : milestone.start_date
                    ? `Starts ${formatDay(milestone.start_date)}`
                    : "No dates yet";

            return (
              <div key={milestone.id} className="flex gap-3 sm:gap-4">
                <div className="flex w-7 shrink-0 flex-col items-center">
                  <span className="inline-flex size-7 items-center justify-center rounded-full border border-border bg-card font-mono text-[11px] font-medium text-foreground/75">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  {index < milestones.length - 1 ? (
                    <span className="mt-1 w-px flex-1 bg-border" aria-hidden="true" />
                  ) : null}
                </div>

                <article className="mb-5 min-w-0 flex-1 rounded-xl border border-border bg-card p-4 transition-colors hover:border-input">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="break-words font-display text-[17px] font-semibold leading-snug tracking-[-0.015em] text-foreground">
                        <button
                          type="button"
                          onClick={() => openEdit(milestone)}
                          className="rounded-sm text-left transition-colors hover:text-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {milestone.title}
                        </button>
                      </h3>
                      <p className="mt-1 inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                        <CalendarRange className="size-3.5 shrink-0" aria-hidden="true" />
                        {dates}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <SimpleTooltip label="Move up" side="top">
                        <Button
                          variant="ghost"
                          size="iconSm"
                          aria-label={`Move ${milestone.title} up`}
                          className="size-7 text-muted-foreground hover:bg-muted hover:text-foreground"
                          disabled={index === 0}
                          onClick={() => moveBy(index, -1)}
                        >
                          <ArrowUp aria-hidden="true" />
                        </Button>
                      </SimpleTooltip>
                      <SimpleTooltip label="Move down" side="top">
                        <Button
                          variant="ghost"
                          size="iconSm"
                          aria-label={`Move ${milestone.title} down`}
                          className="size-7 text-muted-foreground hover:bg-muted hover:text-foreground"
                          disabled={index === milestones.length - 1}
                          onClick={() => moveBy(index, 1)}
                        >
                          <ArrowDown aria-hidden="true" />
                        </Button>
                      </SimpleTooltip>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="iconSm"
                            className="size-7 text-muted-foreground hover:bg-muted hover:text-foreground"
                            aria-label={`Actions for ${milestone.title}`}
                          >
                            <MoreHorizontal aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => openEdit(milestone)}>
                            <Pencil aria-hidden="true" />
                            Edit milestone
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="danger" onSelect={() => setDeleting(milestone)}>
                            <Trash2 aria-hidden="true" />
                            Delete milestone
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  {milestone.description ? (
                    <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-foreground/75">
                      {milestone.description}
                    </p>
                  ) : null}

                  {range ? (
                    <MilestoneBar milestone={milestone} range={range} todayMs={todayMs} />
                  ) : null}

                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <span className="shrink-0 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground/75">
                        {done}/{cards.length}
                      </span>{" "}
                      cards done
                    </span>
                    <Progress
                      value={percent}
                      className="h-1.5 min-w-[80px] flex-1"
                      label={`${milestone.title} progress`}
                    />
                  </div>

                  {cards.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {cards.map((card) => {
                        const isDone = doneColumnIds.has(card.column_id);
                        return (
                          <button
                            key={card.id}
                            type="button"
                            onClick={() => onOpenCard(card)}
                            title={card.title}
                            className={cn(
                              "inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              isDone
                                ? "border-border bg-muted/40 text-muted-foreground line-through decoration-muted-foreground/60"
                                : "border-border bg-muted/70 text-foreground hover:border-input",
                            )}
                          >
                            {isDone ? (
                              <Check className="size-3 shrink-0 text-success" aria-hidden="true" />
                            ) : (
                              <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                            )}
                            <span className="truncate">{card.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-muted-foreground">
                      No cards in this milestone yet. Open a card and pick this milestone to place it here.
                    </p>
                  )}
                </article>
              </div>
            );
          })}

          {unassigned.length > 0 ? (
            <section
              aria-label="Cards not in a milestone"
              className="rounded-xl border border-dashed border-input/70 bg-card/40 p-4"
            >
              <h3 className="text-[13px] font-medium text-foreground/75">
                Not in a milestone <span className="font-mono text-muted-foreground">{unassigned.length}</span>
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Open a card and pick a milestone to place it on the timeline.
              </p>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {unassigned.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => onOpenCard(card)}
                    title={card.title}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1 text-left text-xs text-foreground/75 transition-colors hover:border-input hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="truncate">{card.title}</span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}

      <MilestoneDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditing(null);
        }}
        projectId={projectId}
        milestone={editing}
        linkedCards={editing ? workspace.cards.filter((card) => card.milestone_id === editing.id).length : 0}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={`Delete “${deleting?.title ?? "milestone"}”?`}
        description={
          deletingCardCount > 0
            ? `${deletingCardCount} ${deletingCardCount === 1 ? "card stays" : "cards stay"} on the board and ${deletingCardCount === 1 ? "moves" : "move"} to the unassigned list. This cannot be undone.`
            : "This removes the milestone from your roadmap. This cannot be undone."
        }
        confirmLabel="Delete milestone"
        onConfirm={async () => {
          if (!deleting) return;
          await deleteMilestone.mutateAsync({ id: deleting.id });
          setDeleting(null);
          toast.success("Milestone deleted");
        }}
      />
    </div>
  );
}

function MilestoneBar({
  milestone,
  range,
  todayMs,
}: {
  milestone: Milestone;
  range: { start: number; end: number; span: number };
  todayMs: number;
}) {
  const startMs = milestone.start_date ? dayToMs(milestone.start_date) : NaN;
  const targetMs = milestone.target_date ? dayToMs(milestone.target_date) : NaN;
  const hasStart = !Number.isNaN(startMs);
  const hasTarget = !Number.isNaN(targetMs);
  if (!hasStart && !hasTarget) return null;

  const pct = (ms: number) => Math.max(0, Math.min(100, ((ms - range.start) / range.span) * 100));
  const todayPct = todayMs >= range.start && todayMs <= range.end ? pct(todayMs) : null;

  let left: number;
  let width: number;
  if (hasStart && hasTarget) {
    const from = pct(Math.min(startMs, targetMs));
    const to = pct(Math.max(startMs, targetMs) + DAY_MS);
    left = from;
    width = Math.max(Math.min(to - from, 100 - from), 2);
  } else {
    const at = pct(hasStart ? startMs : targetMs);
    left = Math.max(0, at - 1.25);
    width = 2.5;
  }

  return (
    <div className="relative mt-3 h-2 w-full rounded-full bg-muted" aria-hidden="true">
      <div
        className="absolute inset-y-0 rounded-full bg-primary"
        style={{ left: `${left}%`, width: `${width}%` }}
      />
      {todayPct !== null ? (
        <div
          className="absolute -inset-y-1 w-px rounded-full bg-foreground/50"
          style={{ left: `${todayPct}%` }}
        />
      ) : null}
    </div>
  );
}
