import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Tabs, TabsList, TabsTrigger } from "./tabs";

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
}

interface SegmentedProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: "sm" | "md";
  className?: string;
}

export function Segmented<T extends string>({ options, value, onChange, ariaLabel, size = "md", className }: SegmentedProps<T>) {
  return (
    <Tabs value={value} onValueChange={(next) => onChange(next as T)} className={cn("gap-0", className)}>
      <TabsList aria-label={ariaLabel} className={cn(size === "sm" ? "h-7" : "h-8")}>
        {options.map((option) => {
          const Icon = option.icon;
          return (
            <TabsTrigger
              key={option.value}
              value={option.value}
              className={cn("gap-1.5 px-2.5", size === "sm" ? "text-xs" : "text-[13px]")}
            >
              {Icon ? <Icon className="size-3.5" aria-hidden="true" /> : null}
              {option.label}
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );
}
