import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
  secondary?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({ icon: Icon, title, description, action, secondary, compact, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-strong/80 bg-surface/50 px-6 text-center",
        compact ? "py-10" : "py-16",
        className,
      )}
    >
      <span className="mb-4 inline-flex size-12 items-center justify-center rounded-2xl border border-border bg-surface text-text-2 shadow-sm">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <h2 className="font-display text-lg font-semibold text-text">{title}</h2>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-text-2">{description}</p>
      {action || secondary ? (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {action}
          {secondary}
        </div>
      ) : null}
    </div>
  );
}
