import * as React from "react";
import { cn } from "@/lib/utils";

export interface BdiValueProps extends React.ComponentProps<"bdi"> {
  /** Apply tabular numeral spacing for aligned figures (default: true). */
  tabular?: boolean;
}

/**
 * Shared LTR-isolated bidi primitive for signed currency amounts (`-143 000 دج`),
 * percentages (`-100,0%`, `25–35%`), phone numbers (`+213...`), SKUs, dates,
 * and ROAS multipliers (`16.32×`) inside Arabic RTL prose and tables.
 */
export function BdiValue({
  className,
  tabular = true,
  dir = "ltr",
  children,
  ...props
}: BdiValueProps) {
  return (
    <bdi
      dir={dir}
      data-slot="bdi-value"
      className={cn("bidi-data", tabular && "tabular-nums", className)}
      {...props}
    >
      {children}
    </bdi>
  );
}
