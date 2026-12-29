import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowRight, CheckCircle2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { IconTile } from "@/components/system";

export interface AttentionItem {
  id: string;
  label: string;
  value: number;
  href: string;
  icon: LucideIcon;
  tone?: "neutral" | "warning" | "danger";
}

const TONE: Record<NonNullable<AttentionItem["tone"]>, string> = {
  neutral: "border-border/70 bg-muted/20 text-muted-foreground",
  warning: "border-warning/20 bg-warning-subtle text-warning-ink",
  danger: "border-destructive/20 bg-destructive-subtle text-destructive-ink",
};

export interface AttentionBreakdownSegment {
  id: string;
  label: string;
  value: number;
  tone: "muted" | "warning" | "danger";
}

const SEGMENT: Record<AttentionBreakdownSegment["tone"], string> = {
  muted: "bg-muted-foreground/45",
  warning: "bg-warning/85",
  danger: "bg-destructive/80 dark:bg-destructive/85",
};

interface AttentionCenterProps {
  title: string;
  items: AttentionItem[];
  allClearLabel: string;
  /**
   * Item 1 (5 Nov 2026): the id of the ONE item that leads the page. While its count is above zero it is shown
   * large, once, with one primary action; the other counts stay as quiet rows beside it. Without it (or at zero)
   * the layout is the previous plain list.
   */
  leadId?: string;
  /** Text of the lead's one action (what opening the destination does). */
  leadActionLabel?: string;
  /** Small line above the lead figure ("Needs attention now"). */
  eyebrow?: string;
  /**
   * How the lead count splits (for the late confirmations: how long they have waited). Drawn as a thin bar for the
   * eye; the same numbers are written out as text. Parts with nothing in them are left out.
   */
  leadBreakdown?: AttentionBreakdownSegment[];
}

/**
 * Dashboard attention center.
 *
 * Home surfaces work requiring action before decorative analytics. Counts are
 * exact server facts supplied by their owning business services; zero-value rows
 * disappear so the seller sees a compact exception queue rather than a module
 * launcher.
 */
function AttentionRow({ item, quiet }: { item: AttentionItem; quiet?: boolean }) {
  const Icon = item.icon;
  const tone = item.tone ?? "neutral";
  return (
    <Link
      href={item.href}
      data-attention-row
      className="group flex min-h-14 flex-1 items-center gap-3 px-4 py-3 outline-none transition-colors hover:bg-surface-2/50 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset"
    >
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-control border",
          TONE[quiet ? "neutral" : tone],
        )}
      >
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{item.label}</span>
      <span
        className={cn(
          "tabular-nums",
          quiet ? "text-lg font-semibold text-muted-foreground" : "text-sm font-semibold text-foreground",
        )}
      >
        {item.value}
      </span>
      <ArrowRight
        className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
        aria-hidden="true"
      />
    </Link>
  );
}

export function AttentionCenter({
  title,
  items,
  allClearLabel,
  leadId,
  leadActionLabel,
  eyebrow,
  leadBreakdown,
}: AttentionCenterProps) {
  const active = items.filter((item) => item.value > 0);
  const lead = leadId === undefined ? undefined : active.find((item) => item.id === leadId);

  if (lead) {
    const rest = active.filter((item) => item.id !== lead.id);
    return (
      <section
        data-attention-center="true"
        aria-label={title}
        className="overflow-hidden rounded-surface border border-border bg-card text-card-foreground shadow-layer"
      >
        <div className={cn("grid", rest.length > 0 && "md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]")}>
          <div
            data-attention-lead
            className={cn(
              "flex min-w-0 flex-col justify-between gap-3.5 bg-[radial-gradient(ellipse_at_top,color-mix(in_oklab,var(--destructive)_8%,transparent),transparent_72%)] p-4 md:p-5",
              rest.length > 0 && "border-b border-border/65 md:border-b-0 md:border-e",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              {eyebrow ? (
                <p className="inline-flex w-fit items-center gap-2 rounded-full border border-destructive/25 bg-destructive-subtle px-2.5 py-0.5 text-xs font-medium text-destructive-ink">
                  <span className="size-1.5 shrink-0 rounded-full bg-destructive" aria-hidden="true" />
                  {eyebrow}
                </p>
              ) : <span />}
              <Button size="sm" asChild>
                <Link href={lead.href}>
                  {leadActionLabel ?? lead.label}
                  <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
                </Link>
              </Button>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <p
                data-attention-lead-figure
                className="text-4xl font-semibold leading-none tracking-tight text-foreground tabular-nums"
              >
                {lead.value}
              </p>
              <p className="text-sm font-medium text-foreground sm:text-base">{lead.label}</p>
            </div>
            {(() => {
              const parts = (leadBreakdown ?? []).filter((part) => part.value > 0);
              if (parts.length === 0) return null;
              return (
                <div data-attention-breakdown>
                  <div className="flex h-1.5 max-w-md gap-0.5 overflow-hidden rounded-full bg-surface-2/80 ring-1 ring-border/40" aria-hidden="true">
                    {parts.map((part) => (
                      <span
                        key={part.id}
                        data-attention-segment={part.id}
                        className={cn("h-full min-w-1 first:rounded-s-full last:rounded-e-full", SEGMENT[part.tone])}
                        style={{ flexGrow: part.value, flexBasis: 0 }}
                      />
                    ))}
                  </div>
                  <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    {parts.map((part) => (
                      <li key={part.id} className="inline-flex items-center gap-1.5">
                        <span className={cn("size-2 shrink-0 rounded-full", SEGMENT[part.tone])} aria-hidden="true" />
                        <span>{part.label}</span>
                        <b className="font-semibold tabular-nums text-foreground">{part.value}</b>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })()}
          </div>
          {rest.length > 0 ? (
            <div className="flex min-w-0 flex-col divide-y divide-border/60">
              {rest.map((item) => (
                <AttentionRow key={item.id} item={item} quiet />
              ))}
            </div>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <section data-attention-center="true" className="overflow-hidden rounded-surface border border-border/80 bg-card text-card-foreground">
      <div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {active.length > 0 ? (
          <span className="rounded-control bg-muted px-1.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
            {active.reduce((sum, item) => sum + item.value, 0)}
          </span>
        ) : null}
      </div>

      {active.length === 0 ? (
        <div className="flex items-center gap-2.5 px-3 py-4 text-sm text-muted-foreground">
          <IconTile icon={CheckCircle2} tone="success" size="sm" bordered />
          <span>{allClearLabel}</span>
        </div>
      ) : (
        <div className="divide-y divide-border/70">
          {active.map((item) => (
            <AttentionRow key={item.id} item={item} />
          ))}
        </div>
      )}
    </section>
  );
}
