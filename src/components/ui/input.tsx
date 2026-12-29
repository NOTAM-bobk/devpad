import type { ComponentPropsWithoutRef } from "react";
import { cn } from "../../lib/utils";

const baseField =
  "w-full rounded-lg border border-border bg-surface text-sm text-text transition-[border-color,box-shadow] duration-150 hover:border-border-strong focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25 disabled:cursor-not-allowed disabled:opacity-50";

export function Input({ className, type = "text", ...props }: ComponentPropsWithoutRef<"input">) {
  return <input type={type} className={cn(baseField, "h-9 px-3", className)} {...props} />;
}

export function Textarea({ className, rows = 3, ...props }: ComponentPropsWithoutRef<"textarea">) {
  return <textarea rows={rows} className={cn(baseField, "min-h-[4.5rem] resize-y px-3 py-2 leading-relaxed", className)} {...props} />;
}

export function Label({ className, ...props }: ComponentPropsWithoutRef<"label">) {
  return <label className={cn("text-[13px] font-medium text-text-2", className)} {...props} />;
}

export function Field({
  label,
  htmlFor,
  hint,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <p className="text-xs leading-relaxed text-text-3">{hint}</p> : null}
    </div>
  );
}
