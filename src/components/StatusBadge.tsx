import { STATUS_LABELS, type ProjectStatus } from "../../shared/types";
import { cn } from "../lib/utils";

const styles: Record<ProjectStatus, string> = {
  idea: "bg-violet-soft text-violet",
  building: "bg-accent-soft text-accent-strong",
  paused: "bg-surface-2 text-text-2",
  shipped: "bg-success-soft text-success",
  archived: "bg-surface-2 text-text-3",
};

const dots: Record<ProjectStatus, string> = {
  idea: "bg-violet",
  building: "bg-accent",
  paused: "bg-text-3",
  shipped: "bg-success",
  archived: "bg-text-3",
};

export function StatusBadge({ status, className }: { status: ProjectStatus; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap",
        styles[status],
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", dots[status])} aria-hidden="true" />
      {STATUS_LABELS[status]}
    </span>
  );
}
