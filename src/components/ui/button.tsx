import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "sf-button inline-flex shrink-0 items-center justify-center gap-2 max-sm:min-h-10 max-sm:min-w-10 rounded-control text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: cn(
          "bg-primary text-primary-foreground",
          "shadow-[var(--shadow-btn-rested)] hover:bg-primary-hover hover:shadow-[var(--shadow-btn-hover)]",
          "active:bg-primary active:shadow-[var(--shadow-btn-active)] active:translate-y-px",
          "focus-visible:shadow-[var(--shadow-btn-focused)]",
          "disabled:opacity-100 disabled:bg-primary/75 disabled:text-primary-foreground disabled:shadow-none",
          "dark:disabled:bg-primary/25 dark:disabled:text-foreground/85 dark:disabled:ring-1 dark:disabled:ring-inset dark:disabled:ring-primary/30",
        ),
        destructive:
          "bg-destructive text-white hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:bg-destructive/60 dark:focus-visible:ring-destructive/40",
        outline:
          "border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost:
          "hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        // Compact visual variants keep their precision-pointer dimensions, while
        // the root coarse-pointer authority supplies a non-zero touch minimum in
        // both dimensions. These classes survive Radix `asChild` composition
        // because they travel with the rendered trigger itself.
        default: "sf-button-size-default h-[var(--control-height)] px-4 py-2 has-[>svg]:px-3",
        xs: "sf-button-size-xs h-7 min-h-(--sf-touch-target) min-w-(--sf-touch-target) gap-1 rounded-control px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "sf-button-size-sm h-9 min-h-(--sf-touch-target) min-w-(--sf-touch-target) gap-1.5 rounded-control px-3 has-[>svg]:px-2.5",
        lg: "sf-button-size-lg h-11 rounded-control px-6 has-[>svg]:px-4",
        icon: "sf-button-size-icon size-[var(--control-height)] min-h-(--sf-touch-target) min-w-(--sf-touch-target)",
        "icon-xs": "sf-button-size-icon-xs size-7 min-h-(--sf-touch-target) min-w-(--sf-touch-target) rounded-control [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "sf-button-size-icon-sm size-9 min-h-(--sf-touch-target) min-w-(--sf-touch-target)",
        "icon-lg": "sf-button-size-icon-lg size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-sahelflow-button=""
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
