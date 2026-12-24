import * as React from "react"

import { cn } from "@/lib/utils"

const TECHNICAL_INPUT_TYPES = new Set([
  "date",
  "datetime-local",
  "email",
  "month",
  "number",
  "password",
  "tel",
  "time",
  "url",
  "week",
])

function Input({
  className,
  type,
  dir,
  disabled,
  placeholder,
  "aria-label": ariaLabel,
  ...props
}: React.ComponentProps<"input">) {
  // Natural-language controls inherit the live application direction. `dir=auto`
  // cannot resolve an empty value and therefore makes Arabic placeholders start
  // from the LTR side before the user types. Structurally technical fields stay
  // explicitly LTR; callers can still override either behavior with `dir`.
  const resolvedDir = dir ?? (type && TECHNICAL_INPUT_TYPES.has(type) ? "ltr" : undefined)
  // Disabled explanatory fields cannot be reached to expose their placeholder.
  // Use that already-localized placeholder as a bounded accessible-name fallback
  // while keeping enabled form controls dependent on their explicit labels.
  const resolvedAriaLabel =
    ariaLabel ?? (disabled && typeof placeholder === "string" ? placeholder : undefined)

  return (
    <input
      type={type}
      dir={resolvedDir}
      disabled={disabled}
      placeholder={placeholder}
      aria-label={resolvedAriaLabel}
      data-slot="input"
      className={cn(
        "h-[var(--control-height)] w-full min-w-0 rounded-control border border-input bg-card px-3 py-1 text-start text-base transition-[color,box-shadow] outline-none selection:bg-primary selection:text-primary-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-muted/40 disabled:text-muted-foreground disabled:opacity-100 md:text-sm dark:bg-input/30",
        "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
        "aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
        className
      )}
      {...props}
    />
  )
}

export { Input }
