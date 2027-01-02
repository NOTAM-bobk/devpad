import { STATUS_LABELS, type ProjectStatus } from "../../shared/types";
import { cn } from "../lib/utils";
import { Badge, type BadgeProps } from "./ui/badge";

const VARIANTS: Record<ProjectStatus, BadgeProps["variant"]> = {
  idea: "outline",
  building: "outline",
  paused: "outline",
  shipped: "outline",
  archived: "outline",
};

const DOTS: Record<ProjectStatus, string> = {
  idea: "bg-violet",
  building: "bg-warning",
  paused: "bg-muted-foreground",
  shipped: "bg-success",
  archived: "bg-muted-foreground",
};

export function StatusBadge({ status, className }: { status: ProjectStatus; className?: string }) {
  return (
    <Badge variant={VARIANTS[status]} className={cn("gap-1.5 rounded-full px-2.5 py-0.5", className)}>
      <span className={cn("size-1.5 rounded-full", DOTS[status])} aria-hidden="true" />
      {STATUS_LABELS[status]}
    </Badge>
  );
}
