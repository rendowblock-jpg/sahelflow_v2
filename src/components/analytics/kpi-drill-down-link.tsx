import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

/**
 * Drill-down link for chart and section headers. Shows a concise readable
 * label alongside a directional arrow so the affordance is self-explanatory
 * instead of floating as an orphaned icon.
 */
export function KpiDrillDownLink({
  href,
  label,
}: {
  href: string;
  label: string;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      className="inline-flex min-h-8 max-sm:min-h-10 shrink-0 items-center gap-1 rounded-control px-2 text-xs font-medium text-muted-foreground transition-colors outline-none hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span>{label}</span>
      <ArrowUpRight className="size-3.5 shrink-0 rtl:-scale-x-100" aria-hidden="true" />
    </Link>
  );
}
