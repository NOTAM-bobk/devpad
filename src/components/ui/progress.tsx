import { cn } from "../../lib/utils";

interface ProgressProps {
  value: number;
  color?: string;
  className?: string;
  barClassName?: string;
  label?: string;
}

export function Progress({ value, color, className, barClassName, label }: ProgressProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(Number.isFinite(value) ? value : 0)));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      aria-label={label}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-surface-2", className)}
    >
      <div
        className={cn("h-full rounded-full transition-[width] duration-500 ease-out", barClassName)}
        style={{ width: `${clamped}%`, background: color ?? "var(--accent)" }}
      />
    </div>
  );
}
