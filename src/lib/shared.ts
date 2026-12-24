// ════════════════════════════════════════════════════════════════════════════
// SahelFlow — Shared Utilities & Status Configuration
// Single source of truth for status colors, labels, formatting
//
// NOTE: This module returns i18n KEYS (not translated strings). Callers must
// pass the key through `t()` (client) or `t()` from `getI18n()` (server) so
// the rendered label respects the active locale (en / fr / ar).
// ════════════════════════════════════════════════════════════════════════════

import { type Locale } from '@/lib/i18n'
import { DZ_CLOCK, intlLocale } from '@/lib/utils'
import { type OrderStatus } from '@/types/domain'

// Currency formatting (formatDZD, formatDZDShort, formatDZDBare) lives in
// src/lib/utils.ts — the canonical source. Was duplicated here (Z-013).

// ── Date Formatting ──────────────────────────────────────────────────────────
//
// Locale-aware variants. The legacy `formatDate` / `formatDateShort` /
// `formatTime` / `timeAgo` / `getGreeting` / `getFormattedDate` helpers that
// hard-coded `fr-DZ` and French text have been removed — all call sites use
// the locale-aware versions in src/lib/utils.ts (which accept a `locale`
// argument) instead. The functions below are kept for any future callers that
// need a locale-aware variant from this module.

// The locale tag map used to be duplicated here. There is ONE authority —
// `intlLocale` in src/lib/utils.ts — and it is contract-pinned in
// `locale-formatting-contract.test.ts`. A second copy is exactly how the
// Inbox ended up on `fr-FR` while these helpers were on `fr-DZ`, which made
// the same instant render "14:05" on one surface and "02:05 PM" on another.
// `DZ_CLOCK` pins the 24-hour clock Algeria actually writes.

/** Locale-aware short date (e.g. "12 Jan 2025"). */
export function formatDate(iso: string | Date, locale: Locale = 'fr'): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return d.toLocaleDateString(intlLocale(locale), {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

/** Locale-aware very-short date (e.g. "12 Jan"). */
export function formatDateShort(iso: string | Date, locale: Locale = 'fr'): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return d.toLocaleDateString(intlLocale(locale), {
    day: '2-digit',
    month: 'short',
  })
}

/** Locale-aware time (e.g. "14:32"). */
export function formatTime(iso: string | Date, locale: Locale = 'fr'): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return d.toLocaleTimeString(intlLocale(locale), {
    hour: '2-digit',
    minute: '2-digit',
    ...DZ_CLOCK,
  })
}

/** Locale-aware number formatting. */

// ── Status Configuration ─────────────────────────────────────────────────────
//
// Each style carries an `i18nKey` instead of a hardcoded label. Callers render
// the label by passing the key through their `t()` function:
//   const style = orderStatusStyles[status]
//   <span>{t(style.i18nKey)}</span>

export interface StatusStyle {
  i18nKey: string
  dot: string
  bg: string
  text: string
  border: string
  icon: string
  ring: string
}

export const orderStatusStyles: Record<OrderStatus, StatusStyle> = {
  draft: {
    i18nKey: 'orders.status.draft',
    dot: 'bg-muted-foreground',
    bg: 'bg-muted',
    text: 'text-muted-foreground',
    border: 'border-border/80',
    icon: '📝',
    ring: 'ring-border',
  },
  pending: {
    i18nKey: 'orders.status.pending',
    dot: 'bg-warning',
    bg: 'bg-warning-soft',
    text: 'text-warning-ink',
    border: 'border-warning/25',
    icon: '⏳',
    ring: 'ring-warning/20',
  },
  confirmed: {
    i18nKey: 'orders.status.confirmed',
    dot: 'bg-primary',
    bg: 'bg-primary-soft',
    text: 'text-primary-ink',
    border: 'border-primary/20',
    icon: '✓',
    ring: 'ring-primary/20',
  },
  shipped: {
    i18nKey: 'orders.status.shipped',
    dot: 'bg-info',
    bg: 'bg-info-soft',
    text: 'text-info-ink',
    border: 'border-info/20',
    icon: '🚚',
    ring: 'ring-info/20',
  },
  delivered: {
    i18nKey: 'orders.status.delivered',
    dot: 'bg-success',
    bg: 'bg-success-soft',
    text: 'text-success-ink',
    border: 'border-success/20',
    icon: '✅',
    ring: 'ring-success/20',
  },
  returned: {
    i18nKey: 'orders.status.returned',
    dot: 'bg-destructive',
    bg: 'bg-destructive-soft',
    text: 'text-destructive-ink',
    border: 'border-destructive/20',
    icon: '↩',
    ring: 'ring-destructive/20',
  },
  refused: {
    i18nKey: 'orders.status.refused',
    dot: 'bg-destructive',
    bg: 'bg-destructive-soft',
    text: 'text-destructive-ink',
    border: 'border-destructive/25',
    icon: '✕',
    ring: 'ring-destructive/20',
  },
  cancelled: {
    i18nKey: 'orders.status.cancelled',
    dot: 'bg-muted-foreground',
    bg: 'bg-muted',
    text: 'text-muted-foreground',
    border: 'border-border/80',
    icon: '✕',
    ring: 'ring-border',
  },
}

// ── Delivery Provider Config ─────────────────────────────────────────────────
//
// Brand names ("Yalidine", "ZR Express", "EcoTrack Pro", "Maystro") are proper nouns
// and are intentionally NOT translated — they appear the same in all locales.

export const deliveryProviderConfig: Record<string, { color: string; label: string }> = {
  yalidine: { color: 'bg-orange-500', label: 'Yalidine' },
  maystro: { color: 'bg-teal-500', label: 'Maystro' },
  zrexpress: { color: 'bg-teal-500', label: 'ZR Express' },
  zr_express: { color: 'bg-teal-500', label: 'ZR Express' },
  ecotrack: { color: 'bg-sky-500', label: 'EcoTrack Pro' },
  noest: { color: 'bg-sky-500', label: 'EcoTrack Pro' },
}

// ── Customer Status Config ───────────────────────────────────────────────────

/**
 * Courier name for display: the brand label for known couriers, a localized
 * "Manual delivery" for seller-handled shipments, otherwise the stored value.
 * Raw provider ids ("maystro", "manual-courier") never reach the seller.
 */
export function deliveryProviderLabel(
  provider: string | null | undefined,
  t: (key: string) => string,
): string {
  if (!provider) return "—";
  if (provider === "manual" || provider === "manual-courier") {
    return t("deliveries.provider.manual");
  }
  return deliveryProviderConfig[provider]?.label ?? provider;
}

export const customerStatusConfig: Record<string, { i18nKey: string; color: string; bg: string }> = {
  active: { i18nKey: 'common.active', color: 'text-success-ink', bg: 'bg-success-soft border-success/20' },
  inactive: { i18nKey: 'common.inactive', color: 'text-muted-foreground', bg: 'bg-muted border-border/80' },
  blocked: { i18nKey: 'common.blocked', color: 'text-destructive-ink', bg: 'bg-destructive-soft border-destructive/20' },
}

// ── Risk Score Helper ────────────────────────────────────────────────────────

export interface RiskConfig {
  i18nKey: string
  color: string
  bg: string
  progressColor: string
}

export function getRiskConfig(score: number): RiskConfig {
  if (score <= 30) return { i18nKey: 'customers.riskLow', color: 'text-success-ink', bg: 'bg-success', progressColor: 'bg-success' }
  if (score <= 60) return { i18nKey: 'customers.riskMedium', color: 'text-warning-ink', bg: 'bg-warning', progressColor: 'bg-warning' }
  return { i18nKey: 'customers.riskHigh', color: 'text-destructive-ink', bg: 'bg-destructive', progressColor: 'bg-destructive' }
}
