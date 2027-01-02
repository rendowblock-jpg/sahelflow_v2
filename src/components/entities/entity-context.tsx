"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Clock3,
  Package,
  Truck,
} from "lucide-react";
import { BdiValue } from "@/components/ui/bdi-value";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useI18n } from "@/hooks/use-i18n";
import { cn } from "@/lib/utils";

export type EntityKind =
  | "order"
  | "customer"
  | "product"
  | "delivery"
  | "return"
  | "conversation"
  | "settlement";

interface EntityLinkProps {
  href: string;
  label: ReactNode;
  secondary?: ReactNode;
  className?: string;
  compact?: boolean;
}

/**
 * Canonical relationship link. It is always a real link so keyboard,
 * context-menu, copy-link and browser/WebView navigation semantics remain native.
 */
export function EntityLink({
  href,
  label,
  secondary,
  className,
  compact = false,
}: EntityLinkProps) {
  return (
    <Link
      href={href}
      className={cn(
        "group inline-flex min-w-0 items-center gap-1 rounded-control font-medium text-foreground underline-offset-4 outline-none transition-colors hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring",
        // Phone: a 40 px target (R50 sweep: order links 67x20 on /deliveries/[id]).
        "max-sm:min-h-10",
        compact ? "text-xs" : "text-sm",
        className,
      )}
    >
      <span className="min-w-0 truncate font-medium">{label}</span>
      {secondary ? (
        <span className="truncate text-muted-foreground group-hover:text-current">
          {secondary}
        </span>
      ) : null}
    </Link>
  );
}

interface EntityPreviewProps {
  title: ReactNode;
  description?: ReactNode;
  metadata?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}

/** Compact shared entity summary used inside inspectors and relationship panels. */
export function EntityPreview({
  title,
  description,
  metadata,
  actions,
  children,
  className,
}: EntityPreviewProps) {
  return (
    <Card className={cn("shadow-none", className)}>
      <CardHeader className="space-y-1 pb-3">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="truncate text-sm">{title}</CardTitle>
            {description ? (
              <div className="mt-1 text-xs text-muted-foreground">{description}</div>
            ) : null}
          </div>
          {actions ? <div className="shrink-0">{actions}</div> : null}
        </div>
        {metadata ? (
          <div className="text-xs text-muted-foreground">{metadata}</div>
        ) : null}
      </CardHeader>
      {children ? <CardContent className="pt-0">{children}</CardContent> : null}
    </Card>
  );
}

export interface EntityInspectorStepping {
  /** Zero-based index of the currently inspected record in the active page. */
  currentIndex: number;
  /** Total records in the active page. */
  total: number;
  /** Move to the previous record (K shortcut). */
  onPrevious?: () => void;
  /** Move to the next record (J shortcut). */
  onNext?: () => void;
  previousLabel?: string;
  nextLabel?: string;
}

export interface EntityInspectorProps {
  title: ReactNode;
  description?: ReactNode;
  /** Optional status/type badge displayed alongside the drawer title. */
  badge?: ReactNode;
  /** Uncontrolled trigger button. Omit when controlling via open / onOpenChange. */
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Optional J / K stepping controls in the drawer header. */
  stepping?: EntityInspectorStepping;
  fullHref?: string;
  fullLabel?: ReactNode;
  /** Optional sticky actions rendered above the full-page footer link. */
  footerActions?: ReactNode;
  children: ReactNode;
}

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    Boolean(target.isContentEditable)
  );
}

/**
 * Context-preserving 480px slide-over Quick-Action Inspector (Wave 2 Phase 2D).
 * Supports both uncontrolled triggers (Customers/Products) and controlled
 * workbench drawers with J/K record stepping (Orders, Confirmation Queue,
 * Deliveries, Returns). Opening edge follows locale direction automatically
 * (left in RTL, right in LTR); focus trap, Escape-to-close, and focus
 * restoration are handled by the underlying Radix Dialog primitive.
 */
export function EntityInspector({
  title,
  description,
  badge,
  trigger,
  open: controlledOpen,
  onOpenChange,
  stepping,
  fullHref,
  fullLabel,
  footerActions,
  children,
}: EntityInspectorProps) {
  const { t } = useI18n();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : uncontrolledOpen;

  const handleOpenChange = (next: boolean) => {
    if (!isControlled) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  };

  const canStepPrev = Boolean(
    stepping && stepping.onPrevious && stepping.currentIndex > 0,
  );
  const canStepNext = Boolean(
    stepping &&
      stepping.onNext &&
      stepping.currentIndex >= 0 &&
      stepping.currentIndex < stepping.total - 1,
  );

  const steppingRef = useRef(stepping);
  useEffect(() => {
    steppingRef.current = stepping;
  });

  useEffect(() => {
    if (!isOpen || (!canStepNext && !canStepPrev)) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableKeyboardTarget(event.target)) return;
      const current = steppingRef.current;
      if (!current) return;
      const key = event.key.toLowerCase();
      if (key === "j" && canStepNext && current.onNext) {
        event.preventDefault();
        current.onNext();
      } else if (key === "k" && canStepPrev && current.onPrevious) {
        event.preventDefault();
        current.onPrevious();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, canStepNext, canStepPrev]);

  const resolvedFullLabel = fullLabel ?? t("inspector.openFullPage");

  return (
    <Sheet open={isOpen} onOpenChange={handleOpenChange}>
      {trigger ? <SheetTrigger asChild>{trigger}</SheetTrigger> : null}
      <SheetContent
        side="end"
        data-testid="entity-inspector-drawer"
        className="w-[min(94vw,30rem)] gap-0 sm:max-w-[30rem]"
      >
        <SheetHeader className="gap-2 border-b border-border/80 bg-card/60 px-5 py-4 pe-14">
          {stepping && stepping.total > 1 ? (
            <div
              className="flex items-center gap-1.5"
              role="group"
              aria-label={t("inspector.stepNavigation")}
              data-testid="entity-inspector-stepping"
            >
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                className="size-7"
                disabled={!canStepPrev}
                onClick={() => stepping.onPrevious?.()}
                aria-label={stepping.previousLabel ?? t("inspector.previousItem")}
                title={stepping.previousLabel ?? t("inspector.previousItem")}
                data-testid="inspector-step-prev"
              >
                <ChevronUp className="size-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                className="size-7"
                disabled={!canStepNext}
                onClick={() => stepping.onNext?.()}
                aria-label={stepping.nextLabel ?? t("inspector.nextItem")}
                title={stepping.nextLabel ?? t("inspector.nextItem")}
                data-testid="inspector-step-next"
              >
                <ChevronDown className="size-3.5" aria-hidden="true" />
              </Button>
              <span className="ms-1 text-xs font-medium text-muted-foreground tabular-nums">
                <BdiValue>
                  {`${Math.max(1, stepping.currentIndex + 1)} / ${stepping.total}`}
                </BdiValue>
              </span>
              <span className="ms-auto hidden items-center gap-1 text-[11px] text-muted-foreground sm:inline-flex">
                <kbd className="rounded border border-border bg-background px-1 py-0.5 font-mono text-[10px] text-foreground">
                  K
                </kbd>
                <kbd className="rounded border border-border bg-background px-1 py-0.5 font-mono text-[10px] text-foreground">
                  J
                </kbd>
              </span>
            </div>
          ) : null}
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <SheetTitle className="min-w-0 truncate">{title}</SheetTitle>
            {badge ? <div className="shrink-0">{badge}</div> : null}
          </div>
          {description ? (
            <SheetDescription className="text-xs leading-5">
              {description}
            </SheetDescription>
          ) : null}
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {children}
        </div>

        {footerActions || fullHref ? (
          <div className="space-y-2 border-t border-border/80 bg-card/50 px-5 py-3.5">
            {footerActions}
            {fullHref ? (
              <Button
                asChild
                variant="outline"
                className="w-full"
                data-testid="inspector-open-full-page"
              >
                <Link href={fullHref}>
                  {resolvedFullLabel}
                  <ArrowUpRight
                    className="ms-2 size-4 rtl:-scale-x-100"
                    aria-hidden="true"
                  />
                </Link>
              </Button>
            ) : null}
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

export type EntityTimelineIcon = "clock" | "package" | "truck";

export interface EntityTimelineItem {
  id: string;
  title: ReactNode;
  timestamp?: ReactNode;
  description?: ReactNode;
  /** Serializable icon token so Server Components can safely provide timeline data. */
  icon?: EntityTimelineIcon;
  tone?: "neutral" | "success" | "warning" | "danger";
}

const TIMELINE_ICONS = {
  clock: Clock3,
  package: Package,
  truck: Truck,
} as const;

const TONE_CLASS = {
  neutral: "border-border bg-muted text-muted-foreground",
  success: "border-success/30 bg-success-soft text-success-ink",
  warning: "border-warning/30 bg-warning-soft text-warning-ink",
  danger: "border-destructive/30 bg-destructive-soft text-destructive-ink",
} as const;

/** Shared semantic history/timeline primitive for entity state and audit facts. */
export function EntityTimeline({ items }: { items: readonly EntityTimelineItem[] }) {
  const { t } = useI18n();
  return (
    <ol className="space-y-3" aria-label={t("common.timeline")}>
      {items.map((item) => {
        const Icon = TIMELINE_ICONS[item.icon ?? "clock"];
        const tone = item.tone ?? "neutral";
        return (
          <li key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
            <div
              className={cn(
                "mt-0.5 flex size-7 items-center justify-center rounded-full border",
                TONE_CLASS[tone],
              )}
              aria-hidden="true"
            >
              <Icon className="size-3.5" />
            </div>
            <div className="min-w-0 border-b border-border/60 pb-3 last:border-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <div className="text-sm font-medium">{item.title}</div>
                {item.timestamp ? (
                  <div className="text-xs text-muted-foreground">{item.timestamp}</div>
                ) : null}
              </div>
              {item.description ? (
                <div className="mt-1 text-xs leading-5 text-muted-foreground">
                  {item.description}
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
