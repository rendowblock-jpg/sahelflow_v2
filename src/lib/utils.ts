import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * The system type ramp (`INTERFACE_SYSTEM.md` §4) registered as font sizes.
 *
 * tailwind-merge only knows Tailwind's stock sizes, so it classified
 * `text-caption`, `text-body-sm` and `text-title-*` as colours: any `cn()` that
 * also set a text colour silently dropped the size, and the element fell back
 * to its inherited size.
 */
export const TYPE_RAMP_SIZES = [
  "2xs",
  "caption",
  "body-sm",
  "body",
  "title-3",
  "title-2",
  "title-1",
  "display",
] as const;

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: [...TYPE_RAMP_SIZES] }],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export type SupportedLocale = "ar" | "fr" | "en";

const LOCALE_MAP: Record<SupportedLocale, string> = {
  ar: "ar-DZ",
  fr: "fr-DZ",
  en: "en-GB",
};

const DZD_SUFFIX: Record<SupportedLocale, string> = {
  ar: " دج",
  fr: " DA",
  en: " DA",
};

const LTR_ISOLATE = "\u2066";
const POP_DIRECTIONAL_ISOLATE = "\u2069";

function supportedLocale(locale: string): SupportedLocale {
  return locale === "ar" || locale === "en" ? locale : "fr";
}

export function intlLocale(locale: string = "fr"): string {
  return LOCALE_MAP[supportedLocale(locale)];
}

/** What `numberFormatter` returns: the part of `Intl.NumberFormat` the app uses. */
export type SellerNumberFormat = Pick<Intl.NumberFormat, "format" | "formatToParts" | "resolvedOptions">;

/**
 * THE way to format a number for a seller: use it instead of `new Intl.NumberFormat(...)`.
 *
 * CLDR groups Algerian Arabic thousands with a dot ("12.500"), a seller reads that as a decimal
 * point, and French on the same screen says "12 500". Arabic therefore takes French's separator.
 * Everything else stays the locale's own (Western digits, decimal comma, compact units, percent).
 * The separator is read from fr-DZ so Arabic can never drift from French.
 */
export function numberFormatter(locale: string, options?: Intl.NumberFormatOptions): SellerNumberFormat {
  const base = new Intl.NumberFormat(locale, options);
  if (!/^ar(?:-|$)/i.test(base.resolvedOptions().locale)) return base;

  const formatToParts: SellerNumberFormat["formatToParts"] = (value) =>
    base
      .formatToParts(value)
      .map((part) => (part.type === "group" ? { ...part, value: frenchGroupSeparator() } : part));
  return {
    format: (value) =>
      formatToParts(value)
        .map((part) => part.value)
        .join(""),
    formatToParts,
    resolvedOptions: () => base.resolvedOptions(),
  };
}

let frenchGroup: string | undefined;
function frenchGroupSeparator(): string {
  frenchGroup ??=
    new Intl.NumberFormat(LOCALE_MAP.fr).formatToParts(1_000_000).find((part) => part.type === "group")?.value ??
    "\u00a0";
  return frenchGroup;
}

/**
 * THE clock convention for every seller-facing time in SahelFlow: 24-hour.
 *
 * Algeria writes time on a 24-hour clock in all three product languages, but
 * CLDR does not agree with itself about that across our locale map — `ar-DZ`
 * and `fr-DZ` both carry a 12-hour pattern (`02:05 م` / `02:05 PM`) while
 * `en-GB` carries a 24-hour one. Shipping the raw CLDR preference made the app
 * contradict ITSELF in French: `formatDateTime` rendered "02:05 PM" on the
 * order and analytics surfaces while the Inbox rendered "14:05" for the same
 * instant, because the Inbox had independently reached for `fr-FR`.
 *
 * The locale map stays Algeria-aware (it is contract-pinned in
 * `locale-formatting-contract.test.ts`, and it is what makes Arabic digits,
 * grouping and month names correct). Only the clock is pinned on top of it, so
 * every surface agrees. Spread this into any `Intl.DateTimeFormat` options
 * object that carries an `hour` field.
 */
export const DZ_CLOCK = { hour12: false } as const;

/**
 * Canonical locale-aware time-of-day ("14:05") on the 24-hour clock.
 * Prefer this over hand-built `Intl.DateTimeFormat` calls in product code.
 */
export function formatTimeOfDay(
  date: Date | string,
  locale: SupportedLocale = "fr",
): string {
  const value = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat(LOCALE_MAP[locale], {
    hour: "2-digit",
    minute: "2-digit",
    ...DZ_CLOCK,
  }).format(value);
}

/**
 * The date and time of a row in an exported file (orders, deliveries, returns): the language's own date and separator, then
 * the time on the 24-hour clock (DZ_CLOCK). Without DZ_CLOCK the French and Arabic files read "4:05:07 PM" and "4:05:07 م".
 */
export function formatExportDateTime(value: Date, locale: string = "fr"): string {
  return value.toLocaleString(intlLocale(locale), DZ_CLOCK);
}

/** Canonical integer-DZD formatter for every seller-facing surface. */
export function formatDZD(amount: number, locale: string = "fr"): string {
  const resolved = supportedLocale(locale);
  const formatted = numberFormatter(LOCALE_MAP[resolved], {
    style: "decimal",
    maximumFractionDigits: 0,
  }).format(amount);
  const numeric = amount < 0 && resolved === "ar" ? isolateLtr(formatted) : formatted;
  return numeric + DZD_SUFFIX[resolved];
}

/** Bare locale-aware integer number for contexts that provide their own unit. */
export function formatDZDBare(amount: number, locale: string = "fr"): string {
  const resolved = supportedLocale(locale);
  return numberFormatter(LOCALE_MAP[resolved], {
    style: "decimal",
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Split DZD formatting into an isolated signed numeric run and its localized
 * currency suffix ("دج" / "DA") so RTL surfaces wrap ONLY the signed number in
 * <BdiValue dir="ltr"> and keep "دج" in natural RTL reading order.
 */
export function formatDZDParts(
  amount: number,
  locale: string = "fr",
): { numeric: string; suffix: string } {
  const resolved = supportedLocale(locale);
  return {
    numeric: formatDZDBare(amount, resolved).replace(/[\u200E\u200F\u061C]/g, ""),
    suffix: DZD_SUFFIX[resolved].trim(),
  };
}

/**
 * Canonical compact numeric display for analytical/chart surfaces.
 *
 * Intl owns the localized compact unit (including Arabic ألف), while callers can
 * place the resulting technical value inside one explicit LTR bidi isolate. That
 * distinction matters in Arabic: FSI resolves a digit-leading label from its
 * first strong character (the Arabic compact unit), which can reorder the number,
 * sign and unit even though the value itself is a left-to-right technical run.
 */
export function formatCompactNumber(
  amount: number,
  locale: string = "fr",
): string {
  const resolved = supportedLocale(locale);
  return numberFormatter(LOCALE_MAP[resolved], {
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(amount);
}

/** Keep a numeric/technical label stable inside surrounding RTL product chrome. */
export function isolateLtr(value: string): string {
  return `${LTR_ISOLATE}${value}${POP_DIRECTIONAL_ISOLATE}`;
}

/** Compact DZD display that preserves localized digits, compact units and suffix. */
export function formatDZDShort(
  amount: number,
  locale: string = "fr",
): string {
  const resolved = supportedLocale(locale);
  return `${formatCompactNumber(amount, resolved)}${DZD_SUFFIX[resolved]}`;
}

export function formatDate(
  date: Date | string,
  locale: SupportedLocale = "fr",
): string {
  const value = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat(LOCALE_MAP[locale], {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(value);
}

export function formatDateTime(
  date: Date | string,
  locale: SupportedLocale = "fr",
): string {
  const value = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat(LOCALE_MAP[locale], {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...DZ_CLOCK,
  }).format(value);
}

/**
 * Canonical relative-time formatter. Intl owns Arabic digit shaping, grammatical
 * plural forms, French/English phrasing and locale punctuation; product code must
 * not concatenate raw JS numbers into translated relative-time sentences.
 */
export function formatRelative(
  date: Date | string,
  locale: SupportedLocale = "fr",
  now: Date | number = Date.now(),
): string {
  const value = typeof date === "string" ? new Date(date) : date;
  const nowMs = typeof now === "number" ? now : now.getTime();
  const deltaMs = value.getTime() - nowMs;
  const absSeconds = Math.abs(deltaMs) / 1000;
  const formatter = new Intl.RelativeTimeFormat(LOCALE_MAP[locale], {
    numeric: "auto",
    style: "long",
  });

  if (absSeconds < 60) {
    return formatter.format(Math.round(deltaMs / 1000), "second");
  }

  const absMinutes = absSeconds / 60;
  if (absMinutes < 60) {
    return formatter.format(Math.round(deltaMs / 60_000), "minute");
  }

  const absHours = absMinutes / 60;
  if (absHours < 24) {
    return formatter.format(Math.round(deltaMs / 3_600_000), "hour");
  }

  const absDays = absHours / 24;
  if (absDays < 30) {
    return formatter.format(Math.round(deltaMs / 86_400_000), "day");
  }

  return formatDate(value, locale);
}

type OperationalAgeUnit = "minute" | "hour" | "day" | "week";

function formatOperationalAgeUnit(
  value: number,
  unit: OperationalAgeUnit,
  locale: SupportedLocale,
): string {
  return numberFormatter(LOCALE_MAP[locale], {
    style: "unit",
    unit,
    unitDisplay: "short",
    maximumFractionDigits: 0,
  }).format(value);
}

/**
 * Compact seller-facing elapsed age with at most two meaningful units.
 *
 * Long-running queues must not degrade into debug-like values such as
 * `1349h 9m`. The display promotes elapsed time through minutes, hours, days,
 * and weeks while Intl owns each locale's number/unit grammar.
 */
export function formatOperationalAge(
  totalMinutes: number,
  locale: SupportedLocale = "fr",
): string {
  const minutes = Number.isFinite(totalMinutes)
    ? Math.max(0, Math.floor(totalMinutes))
    : 0;

  if (minutes < 60) {
    return formatOperationalAgeUnit(minutes, "minute", locale);
  }

  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60);
    const remainderMinutes = minutes % 60;
    return [
      formatOperationalAgeUnit(hours, "hour", locale),
      remainderMinutes > 0
        ? formatOperationalAgeUnit(remainderMinutes, "minute", locale)
        : null,
    ]
      .filter(Boolean)
      .join(" ");
  }

  if (minutes < 7 * 24 * 60) {
    const days = Math.floor(minutes / (24 * 60));
    const remainderHours = Math.floor((minutes % (24 * 60)) / 60);
    return [
      formatOperationalAgeUnit(days, "day", locale),
      remainderHours > 0
        ? formatOperationalAgeUnit(remainderHours, "hour", locale)
        : null,
    ]
      .filter(Boolean)
      .join(" ");
  }

  const weeks = Math.floor(minutes / (7 * 24 * 60));
  const remainderDays = Math.floor((minutes % (7 * 24 * 60)) / (24 * 60));
  return [
    formatOperationalAgeUnit(weeks, "week", locale),
    remainderDays > 0
      ? formatOperationalAgeUnit(remainderDays, "day", locale)
      : null,
  ]
    .filter(Boolean)
    .join(" ");
}

export function generateOrderNumber(sequence: number): string {
  return `ORD-${String(sequence).padStart(4, "0")}`;
}

export function isValidDZPhone(phone: string): boolean {
  return /^0[5-7]\d{8}$/.test(phone.replace(/\s/g, ""));
}
