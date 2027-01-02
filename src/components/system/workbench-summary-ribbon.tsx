import type { ReactNode } from "react";
import Link from "next/link";

import { BdiValue } from "@/components/ui/bdi-value";
import { cn, formatDZDParts } from "@/lib/utils";

export type WorkbenchSummaryTone = "neutral" | "positive" | "warning" | "danger";

export interface WorkbenchSummaryMetric {
  /** Stable identifier for DOM hooks and tests. */
  id: string;
  /** Concise localized metric label. */
  label: string;
  /** Formatted number, text, or structured value node (e.g. WorkbenchSummaryCurrencyValue). */
  value: ReactNode;
  /** Optional subtle contextual hint shown on wide viewports and as tooltip title. */
  hint?: string;
  /** Optional leading icon (14px optical size). */
  icon?: ReactNode;
  /** Semantic accent for the leading icon. Defaults to neutral. */
  tone?: WorkbenchSummaryTone;
  /** Optional URL filter target (preferred on server-rendered operational workbenches). */
  href?: string;
  /** Optional client-side filter toggle handler. */
  onClick?: () => void;
  /** Highlights this metric segment as the currently active filter. */
  active?: boolean;
  /** Optional accessible label override for interactive segments. */
  ariaLabel?: string;
}

export interface WorkbenchSummaryRibbonProps {
  /** Accessible region name (aria-label). */
  label: string;
  /** Ordered 3–4 scannable operational metrics. */
  items: readonly WorkbenchSummaryMetric[];
  className?: string;
}

const TONE_ICON_CLASSES: Record<WorkbenchSummaryTone, string> = {
  neutral: "text-muted-foreground",
  positive: "text-success-ink",
  warning: "text-warning-ink",
  danger: "text-destructive-ink",
};

/**
 * Currency renderer for WorkbenchSummaryRibbon that obeys the SahelFlow RTL bidi
 * rule: ONLY the signed numeric run sits inside <BdiValue dir="ltr">, while the
 * localized currency suffix ("دج" / "DA") stays outside in natural RTL flow.
 */
export function WorkbenchSummaryCurrencyValue({
  amount,
  locale,
}: {
  amount: number | null;
  locale: string;
}) {
  if (amount === null) {
    return <span className="text-muted-foreground">—</span>;
  }
  const { numeric, suffix } = formatDZDParts(amount, locale);
  return (
    <span className="inline-flex items-baseline gap-1">
      <BdiValue>{numeric}</BdiValue>
      <span className="text-xs font-medium text-muted-foreground">{suffix}</span>
    </span>
  );
}

/**
 * Compact single-row horizontal metric ribbon (48px desktop height) for
 * operational workbenches (Orders, Deliveries, Returns, Products, Customers).
 *
 * Replaces 4 tall hero StatCard boxes on table-first workspaces so sellers see
 * actionable summary figures and clickable filter chips while reclaiming
 * ~140–180px of above-the-fold table height. Hero KPI cards remain reserved for
 * decision screens (Dashboard, Analytics, Accounting, Risk).
 */
export function WorkbenchSummaryRibbon({
  label,
  items,
  className,
}: WorkbenchSummaryRibbonProps) {
  return (
    <section
      aria-label={label}
      data-workbench-summary-ribbon="true"
      data-slot="workbench-summary-ribbon"
      className={cn(
        "grid min-w-0 grid-cols-1 overflow-hidden rounded-surface border border-border/80 bg-card text-card-foreground shadow-layer sm:grid-cols-2 lg:flex lg:flex-nowrap lg:items-stretch",
        className,
      )}
    >
      {items.map((item, index) => {
        const tone = item.tone ?? "neutral";
        const isInteractive = Boolean(item.href || item.onClick);
        const isActive = Boolean(item.active);

        const segmentClass = cn(
          "group relative flex min-h-[48px] min-w-0 items-center justify-between gap-2.5 border-border/70 px-3.5 py-2.5 text-start transition-colors duration-150 lg:flex-1 lg:border-s lg:first:border-s-0 sm:px-4",
          index >= 1 && "max-sm:border-t",
          index >= 2 && "sm:max-lg:border-t",
          index % 2 === 1 && "sm:max-lg:border-s",
          isInteractive &&
            "cursor-pointer outline-none hover:bg-accent/55 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          isActive &&
            "bg-primary/[0.07] shadow-[inset_0_-2px_0_0_var(--primary)] dark:bg-primary/[0.12]",
        );

        const valueNode =
          typeof item.value === "number" ? (
            <BdiValue>{item.value}</BdiValue>
          ) : (
            item.value
          );

        const content = (
          <>
            <span className="flex min-w-0 items-center gap-2">
              {item.icon ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-4 shrink-0 items-center justify-center transition-colors [&_svg]:size-3.5",
                    isActive
                      ? "text-primary"
                      : TONE_ICON_CLASSES[tone],
                    isInteractive && !isActive && tone === "neutral" && "group-hover:text-foreground",
                  )}
                >
                  {item.icon}
                </span>
              ) : null}
              <span
                data-ribbon-label="true"
                className={cn(
                  "truncate text-xs font-medium leading-5 transition-colors",
                  isActive
                    ? "text-foreground"
                    : "text-muted-foreground",
                  isInteractive && !isActive && "group-hover:text-foreground",
                )}
              >
                {item.label}
              </span>
              {item.hint ? (
                <span
                  data-ribbon-hint="true"
                  className="hidden shrink-0 text-xs text-muted-foreground/80 tabular-nums 2xl:inline"
                >
                  {item.hint}
                </span>
              ) : null}
            </span>
            <span
              data-ribbon-value="true"
              className="shrink-0 whitespace-nowrap text-base font-semibold leading-none tracking-tight text-foreground tabular-nums rtl:tracking-normal"
            >
              {valueNode}
            </span>
          </>
        );

        if (item.href) {
          return (
            <Link
              key={item.id}
              href={item.href}
              title={item.hint}
              aria-label={item.ariaLabel}
              aria-current={isActive ? "page" : undefined}
              data-ribbon-item={item.id}
              data-ribbon-interactive="true"
              data-active={isActive ? "true" : undefined}
              data-tone={tone}
              className={segmentClass}
            >
              {content}
            </Link>
          );
        }

        if (item.onClick) {
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              title={item.hint}
              aria-label={item.ariaLabel}
              aria-pressed={isActive}
              data-ribbon-item={item.id}
              data-ribbon-interactive="true"
              data-active={isActive ? "true" : undefined}
              data-tone={tone}
              className={segmentClass}
            >
              {content}
            </button>
          );
        }

        return (
          <div
            key={item.id}
            title={item.hint}
            data-ribbon-item={item.id}
            data-tone={tone}
            className={segmentClass}
          >
            {content}
          </div>
        );
      })}
    </section>
  );
}
