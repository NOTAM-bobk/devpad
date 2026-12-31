import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-md border border-transparent px-1.5 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3 [&>svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a&]:hover:bg-primary/90",
        accent: "bg-brand-soft text-brand-strong [a&]:hover:bg-brand-soft/80",
        secondary: "bg-secondary text-secondary-foreground [a&]:hover:bg-secondary/90",
        neutral: "bg-muted text-muted-foreground [a&]:hover:bg-muted/80",
        success: "bg-success-soft text-success [a&]:hover:bg-success-soft/80",
        info: "bg-info-soft text-info [a&]:hover:bg-info-soft/80",
        violet: "bg-violet-soft text-violet [a&]:hover:bg-violet-soft/80",
        destructive: "bg-destructive/10 text-destructive [a&]:hover:bg-destructive/15",
        danger: "bg-destructive/10 text-destructive [a&]:hover:bg-destructive/15",
        outline: "border-border text-muted-foreground [a&]:hover:bg-accent [a&]:hover:text-accent-foreground",
        ghost: "[a&]:hover:bg-accent [a&]:hover:text-accent-foreground",
        link: "text-brand-strong underline-offset-4 [a&]:hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

type BadgeProps = React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean };

function Badge({ className, variant = "default", asChild = false, ...props }: BadgeProps) {
  const Comp = asChild ? Slot.Root : "span";

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants, type BadgeProps };
