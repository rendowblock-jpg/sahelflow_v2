import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Orders page KPI cards — consistent with StatCard across Dashboard,
 * Confirmation Queue, Storefronts, Products, and Delivery.
 */
export function OrdersKpiStrip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section
      aria-label={label}
      data-orders-kpi-strip
      className="grid min-w-0 grid-cols-1 gap-3.5 sm:grid-cols-3"
    >
      {children}
    </section>
  );
}

export function OrdersKpiItem({
  label,
  value,
  href,
  icon,
}: {
  label: ReactNode;
  value: ReactNode;
  href: string;
  icon?: ReactNode;
}) {
  return (
    <Link
      href={href}
      data-orders-kpi-item
      data-slot="operational-metric"
      className="group relative flex min-w-0 flex-col justify-between rounded-surface border border-border/80 bg-card px-4 py-3.5 text-card-foreground shadow-layer outline-none transition-[background-color,border-color,box-shadow] duration-150 hover:border-border hover:bg-surface-1/70 hover:shadow-elevated focus-visible:ring-2 focus-visible:ring-ring/60"
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <span
          data-orders-kpi-label
          className="line-clamp-2 min-w-0 flex-1 text-xs font-medium leading-5 text-muted-foreground transition-colors group-hover:text-foreground sm:text-sm"
        >
          {label}
        </span>
        {icon ? (
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-control border border-border/70 bg-surface-2/70 text-muted-foreground transition-colors group-hover:border-border group-hover:text-foreground [&_svg]:size-4"
          >
            {icon}
          </span>
        ) : null}
      </div>
      <span
        data-orders-kpi-figure
        className="mt-2.5 block whitespace-nowrap text-2xl font-semibold leading-9 tracking-tight text-foreground tabular-nums rtl:tracking-normal md:text-[1.75rem]"
      >
        {value}
      </span>
    </Link>
  );
}
