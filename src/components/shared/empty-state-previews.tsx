import {
  BadgeCheck,
  CheckCircle2,
  Gift,
  History,
  Scale,
  Sparkles,
  Star,
} from "lucide-react";

/**
 * Guided miniature wireframe previews for empty states (Wave 2 — Phase 2E).
 *
 * Pure presentational Server Components: zero hooks, zero hardcoded prose,
 * semantic surface tokens, and logical RTL/LTR geometry so every preview reads
 * cleanly in Arabic RTL, French LTR, and English LTR across Light & Dark themes.
 */

/** Miniature COD remittance flow: Collected -> Courier Fees -> Net Settled. */
export function CodReconciliationPreview() {
  return (
    <div
      data-empty-preview="cod-reconciliation"
      className="rounded-surface border border-border/75 bg-card/85 p-3 shadow-xs"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <span className="inline-flex size-6 items-center justify-center rounded-control border border-primary/20 bg-primary-soft text-primary-ink">
          <Scale className="size-3.5" aria-hidden="true" />
        </span>
        <span className="h-2 w-20 rounded-full bg-muted" />
        <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-medium text-success-ink">
          <CheckCircle2 className="size-2.5" aria-hidden="true" />
          <span className="h-1.5 w-7 rounded-full bg-current opacity-60" />
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <div className="rounded-control border border-border/60 bg-muted/35 p-2">
          <div className="h-1.5 w-8 rounded-full bg-muted-foreground/30" />
          <div className="mt-2 h-2.5 w-11 rounded-full bg-foreground/20" />
        </div>
        <div className="rounded-control border border-border/60 bg-muted/35 p-2">
          <div className="h-1.5 w-7 rounded-full bg-muted-foreground/30" />
          <div className="mt-2 h-2.5 w-9 rounded-full bg-warning/40" />
        </div>
        <div className="rounded-control border border-primary/25 bg-primary-subtle p-2">
          <div className="h-1.5 w-8 rounded-full bg-primary/45" />
          <div className="mt-2 h-2.5 w-12 rounded-full bg-primary/65" />
        </div>
      </div>
    </div>
  );
}

/** Miniature mobile COD landing page wireframe (hero, price chip, checkout CTA). */
export function StorefrontLandingPreview() {
  return (
    <div
      data-empty-preview="storefront-landing"
      className="mx-auto max-w-[13.5rem] rounded-surface border border-border/75 bg-card/85 p-3 shadow-xs"
    >
      <div className="flex items-center justify-between gap-2 pb-2">
        <span className="inline-flex items-center gap-1 text-primary">
          <Sparkles className="size-3" aria-hidden="true" />
          <span className="h-1.5 w-14 rounded-full bg-foreground/25" />
        </span>
        <span className="h-3 w-10 rounded-full bg-primary-soft" />
      </div>
      <div className="flex items-center gap-2.5 rounded-control border border-border/60 bg-muted/30 p-2">
        <div className="size-10 shrink-0 rounded-control bg-gradient-to-br from-primary/25 to-muted" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="h-2 w-4/5 rounded-full bg-foreground/25" />
          <div className="h-1.5 w-3/5 rounded-full bg-muted-foreground/30" />
        </div>
      </div>
      <div className="mt-2.5 space-y-1.5">
        <div className="grid grid-cols-2 gap-1.5">
          <div className="h-5 rounded-control border border-border/60 bg-background/80" />
          <div className="h-5 rounded-control border border-border/60 bg-background/80" />
        </div>
        <div className="h-6 rounded-control bg-primary/80" />
      </div>
    </div>
  );
}

/** Miniature 3-tier quantity offer ladder highlighting the best-value bundle. */
export function StorefrontOffersPreview() {
  return (
    <div
      data-empty-preview="storefront-offers"
      className="rounded-surface border border-border/75 bg-card/85 p-3 shadow-xs"
    >
      <div className="mb-2 flex items-center gap-1.5">
        <Gift className="size-3.5 text-primary" aria-hidden="true" />
        <span className="h-2 w-24 rounded-full bg-foreground/20" />
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between rounded-control border border-border/60 bg-muted/30 px-2.5 py-1.5">
          <span className="h-2 w-12 rounded-full bg-muted-foreground/35" />
          <span className="h-2 w-10 rounded-full bg-foreground/20" />
        </div>
        <div className="flex items-center justify-between rounded-control border border-primary/35 bg-primary-subtle px-2.5 py-1.5">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-primary" />
            <span className="h-2 w-14 rounded-full bg-primary/70" />
          </span>
          <span className="h-3.5 w-11 rounded-full bg-primary/25" />
        </div>
        <div className="flex items-center justify-between rounded-control border border-border/60 bg-muted/30 px-2.5 py-1.5">
          <span className="h-2 w-16 rounded-full bg-muted-foreground/35" />
          <span className="h-2 w-11 rounded-full bg-success/45" />
        </div>
      </div>
    </div>
  );
}

/** Miniature order-verified 5-star review moderation card. */
export function StorefrontReviewsPreview() {
  return (
    <div
      data-empty-preview="storefront-reviews"
      className="rounded-surface border border-border/75 bg-card/85 p-3 shadow-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-0.5 text-warning">
          {[1, 2, 3, 4, 5].map((index) => (
            <Star
              key={index}
              className="size-3 fill-current"
              aria-hidden="true"
            />
          ))}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-success-ink">
          <BadgeCheck className="size-3" aria-hidden="true" />
          <span className="h-1.5 w-8 rounded-full bg-current opacity-60" />
        </span>
      </div>
      <div className="mt-2.5 space-y-1.5">
        <div className="h-2 w-full rounded-full bg-foreground/20" />
        <div className="h-2 w-3/4 rounded-full bg-muted-foreground/30" />
      </div>
      <div className="mt-2.5 flex items-center justify-end gap-1.5">
        <span className="h-4 w-12 rounded-control border border-border/70 bg-muted/40" />
        <span className="h-4 w-14 rounded-control bg-primary/70" />
      </div>
    </div>
  );
}

/** Miniature chronological stock audit trail timeline (+restock, -order dispatch). */
export function ProductStockHistoryPreview() {
  return (
    <div
      data-empty-preview="product-stock-history"
      className="rounded-surface border border-border/75 bg-card/85 p-3 shadow-xs"
    >
      <div className="mb-2 flex items-center gap-1.5">
        <History className="size-3.5 text-primary" aria-hidden="true" />
        <span className="h-2 w-24 rounded-full bg-foreground/20" />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-success" />
            <span className="h-2 w-20 rounded-full bg-foreground/20" />
          </span>
          <span className="h-3.5 w-10 rounded-full bg-success-soft" />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-primary" />
            <span className="h-2 w-24 rounded-full bg-muted-foreground/30" />
          </span>
          <span className="h-3.5 w-9 rounded-full bg-muted" />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-muted-foreground/50" />
            <span className="h-2 w-16 rounded-full bg-muted-foreground/25" />
          </span>
          <span className="h-3.5 w-11 rounded-full bg-muted" />
        </div>
      </div>
    </div>
  );
}
