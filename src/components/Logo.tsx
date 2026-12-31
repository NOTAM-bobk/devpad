import { cn } from "../lib/utils";

/** The DevPad mark: a terminal prompt in ink on marigold. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8 shrink-0", className)}>
      <rect width="32" height="32" rx="8" fill="var(--primary)" />
      <path
        d="M9.5 10.5 14 16l-4.5 5.5"
        fill="none"
        stroke="var(--primary-foreground)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="17" y="18.6" width="6" height="3" rx="1.5" fill="var(--primary-foreground)" />
    </svg>
  );
}

export function Wordmark({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark className={markClassName} />
      <span className="font-display text-[21px] font-semibold leading-none tracking-[-0.03em] text-foreground">DevPad</span>
    </span>
  );
}
