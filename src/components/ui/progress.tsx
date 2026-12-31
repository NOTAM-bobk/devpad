import * as React from "react";
import { Progress as ProgressPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

function Progress({
  className,
  value,
  color,
  barClassName,
  label,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root> & {
  color?: string;
  barClassName?: string;
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? Number(value) : 0));

  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      aria-label={label}
      value={clamped}
      className={cn("relative h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={cn("h-full w-full flex-1 rounded-full bg-primary transition-transform duration-500 ease-out", barClassName)}
        style={{
          transform: `translateX(-${100 - clamped}%)`,
          ...(color ? { background: color } : {}),
        }}
      />
    </ProgressPrimitive.Root>
  );
}

export { Progress };
