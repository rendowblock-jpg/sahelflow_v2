"use client";

/**
 * WilayaCommuneSelect — shared localized wilaya + commune dropdown pair.
 *
 * Why this exists:
 * - Replaces inconsistent inline implementations (some used plain <Input>,
 *   some used <Select> with English-only names).
 * - Always renders the localized name (Arabic / French / English) based on
 *   the active locale.
 * - Single source of truth — used by order form, customer form, storefront,
 *   and anywhere else wilaya/commune selection is needed.
 *
 * Pattern: shadcn v4 Select + lazy commune fetch from /api/communes?wilaya=X
 * (keeps the 197KB communes.json out of the client bundle — T-019).
 */

import { useEffect, useId, useRef, useState, useMemo } from "react";
import { Loader2 } from "lucide-react";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useI18n } from "@/hooks/use-i18n";
import { resolveCommuneName } from "@/lib/commune-name";
import type { Locale } from "@/lib/i18n";
import {
  createStorefrontTranslator,
  type StorefrontTranslator,
} from "@/lib/i18n/storefront-locale";
import wilayasData from "../../../data/wilayas.json";
import { CommuneSearchBox } from "./commune-search-box";

interface Wilaya {
  code: number;
  name: string;
  nameAr: string;
  zone: string;
}

interface Commune {
  code: number;
  wilayaCode: number;
  name: string;
  nameAr: string;
  postCode?: string;
}

interface WilayaCommuneSelectProps {
  /** Current wilaya value (English name — what's stored in the DB) */
  wilaya: string;
  /** Current commune value (English name — what's stored in the DB) */
  commune: string;
  /** Called when wilaya changes. Commune is reset to "" automatically. */
  onWilayaChange: (wilaya: string) => void;
  /** Called when commune changes. */
  onCommuneChange: (commune: string) => void;
  /** Layout: "grid" (2-col side-by-side) or "stack" (vertical). Default: grid */
  layout?: "grid" | "stack";
  /** Show labels above the dropdowns. Default: true */
  showLabels?: boolean;
  /** Wilaya label override (defaults to i18n key `orders.wilaya`) */
  wilayaLabel?: string;
  /** Commune label override (defaults to i18n key `orders.commune`) */
  communeLabel?: string;
  /** Disable both dropdowns */
  disabled?: boolean;
  /** Required field markers */
  required?: boolean;
  /** aria-describedby for the wilaya trigger (e.g. a parent-rendered field error id) */
  wilayaAriaDescribedby?: string;
  /** aria-describedby for the commune trigger (e.g. a parent-rendered field error id) */
  communeAriaDescribedby?: string;
  /**
   * Show a type-to-find commune box above the two selects (old names and aliases such as "Berika" find Barika). Off by
   * default: it is a second role=combobox on the page, so a form opts in. The selects stay as the fallback.
   */
  search?: boolean;
  /** Optional label override for the commune search box (seller vs buyer voice). */
  searchLabel?: string;
  /** Size variant — default matches order form */
  size?: "default" | "sm";
  /**
   * Explicit locale override for buyer-facing surfaces (public storefront).
   * When set, wilaya/commune names AND dropdown copy follow this locale and
   * the dashboard locale transaction is never mounted — its document
   * lang/dir effect would fight the storefront buyer locale. Dashboard
   * callers omit it and keep the cookie-driven locale untouched (R4-c).
   */
  locale?: Locale;
}

export function WilayaCommuneSelect({
  locale: localeOverride,
  ...rest
}: WilayaCommuneSelectProps) {
  // The buyer storefront passes an explicit locale so wilaya/commune names
  // and placeholder copy follow the BUYER language without mounting the
  // dashboard locale transaction (whose document lang/dir effect would fight
  // the storefront direction). The early return happens before any hook, so
  // the rules of hooks stay intact for both branches.
  if (localeOverride) {
    return (
      <BuyerLocaleWilayaCommuneSelect locale={localeOverride} {...rest} />
    );
  }
  return <DashboardWilayaCommuneSelect {...rest} />;
}

type WilayaCommuneSelectCoreProps = Omit<WilayaCommuneSelectProps, "locale"> & {
  t: StorefrontTranslator;
  locale: Locale;
};

function DashboardWilayaCommuneSelect(
  props: Omit<WilayaCommuneSelectProps, "locale">,
) {
  const { t, locale } = useI18n();
  return <WilayaCommuneSelectCore t={t} locale={locale} {...props} />;
}

function BuyerLocaleWilayaCommuneSelect({
  locale,
  ...rest
}: Omit<WilayaCommuneSelectProps, "locale"> & { locale: Locale }) {
  const t = useMemo(() => createStorefrontTranslator(locale), [locale]);
  return <WilayaCommuneSelectCore t={t} locale={locale} {...rest} />;
}

function WilayaCommuneSelectCore({
  wilaya,
  commune,
  onWilayaChange,
  onCommuneChange,
  layout = "grid",
  showLabels = true,
  wilayaLabel,
  communeLabel,
  disabled = false,
  required = false,
  wilayaAriaDescribedby,
  communeAriaDescribedby,
  size = "default",
  search = false,
  searchLabel,
  t,
  locale,
}: WilayaCommuneSelectCoreProps) {
  // Stable per-instance ids so the Labels associate with their triggers
  // (the pair can render several times on one page).
  const wilayaTriggerId = useId();
  const communeTriggerId = useId();
  const wilayas = wilayasData as Wilaya[];

  const [communes, setCommunes] = useState<Commune[]>([]);
  const [communesLoading, setCommunesLoading] = useState(false);
  // The wilaya code `communes` was fetched for. A pre-fill changes wilaya and commune in one render, while the list
  // still belongs to the previous wilaya; the stored commune is only matched against the list of ITS wilaya.
  const [communesWilaya, setCommunesWilaya] = useState<number | undefined>(undefined);

  const wilayaCode = useMemo(
    () => wilayas.find((w) => w.name === wilaya)?.code,
    [wilaya, wilayas],
  );

  // Fetch communes for the selected wilaya
  useEffect(() => {
    if (!wilayaCode) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- legitimate: clear stale communes when wilaya is unselected
      setCommunes([]);
      return;
    }
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- legitimate: set loading before async fetch
    setCommunesLoading(true);
    fetch(`/api/communes?wilaya=${wilayaCode}`)
      .then((res) => (res.ok ? res.json() : { communes: [] }))
      .then((data) => {
        if (!cancelled) {
          setCommunes(data.communes ?? []);
          setCommunesWilaya(wilayaCode);
        }
      })
      .catch(() => {
        if (!cancelled) setCommunes([]);
      })
      .finally(() => {
        if (!cancelled) setCommunesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [wilayaCode]);

  // A stored commune can be spelled differently from the list ("M'Sila" stored, "M'sila" listed). Show the listed
  // option, and tell the form the listed name once so what it validates and saves is the name the list uses.
  // An unknown or ambiguous commune stays as it is (resolveCommuneName returns it unchanged).
  const resolvedCommune = useMemo(
    () =>
      commune && communesWilaya === wilayaCode && communes.length > 0
        ? resolveCommuneName(wilaya, commune, communes)
        : commune,
    [commune, communes, communesWilaya, wilaya, wilayaCode],
  );
  // The pair last reported, so a parent that keeps the old value is told once, not on every render. Cleared as soon as
  // the value is in step again, so picking another record with the same spelling is reported again.
  const reportedRef = useRef("");
  useEffect(() => {
    if (resolvedCommune === commune) {
      reportedRef.current = "";
      return;
    }
    const token = `${wilaya}\u0000${commune}\u0000${resolvedCommune}`;
    if (reportedRef.current === token) return;
    reportedRef.current = token;
    onCommuneChange(resolvedCommune);
  }, [wilaya, commune, resolvedCommune, onCommuneChange]);

  /** Returns the localized name for a wilaya or commune. */
  function localizeName(item: { name: string; nameAr: string }): string {
    if (locale === "ar") return item.nameAr || item.name;
    return item.name;
  }

  function handleWilayaChange(v: string) {
    onWilayaChange(v);
    onCommuneChange(""); // reset commune when wilaya changes
    setCommunes([]);
  }

  // Radix keeps a hidden native <select> in step with `value`. When that value has no <option> (yet) - the list for the
  // new wilaya is still loading, or the pre-filled name is not in it - the browser reads the native value as "" and
  // Radix reports it as a choice. This select has no empty item, so "" is never the seller's choice: passing it on
  // wiped the commune a saved customer had just pre-filled, on the first pick only (the list is loaded by the second).
  function handleCommuneSelect(v: string) {
    if (v === "") return;
    onCommuneChange(v);
  }

  function handleSearchPick(wilayaName: string, communeName: string) {
    setCommunes([]);
    onWilayaChange(wilayaName);
    onCommuneChange(communeName);
  }
  const wilayaNameOf = (code: string) =>
    wilayas.find((w) => String(w.code).padStart(2, "0") === code)?.name ?? "";

  const containerClass = layout === "grid"
    ? "grid grid-cols-2 gap-3"
    : "flex flex-col gap-3";

  const labelClass = size === "sm" ? "text-xs" : "text-xs";
  // Each picker fills its grid cell, like every other form field.
  const triggerClass = size === "sm" ? "h-8 w-full" : "w-full";

  return (
    <div className={containerClass}>
      {search && (
        <div className={layout === "grid" ? "col-span-2" : undefined}>
          <CommuneSearchBox
            locale={locale}
            disabled={disabled}
            wilayaName={wilayaNameOf}
            onPick={handleSearchPick}
            label={searchLabel}
          />
        </div>
      )}
      <div className="space-y-1.5">
        {showLabels && (
          <Label className={labelClass} htmlFor={wilayaTriggerId}>
            {wilayaLabel ?? t("orders.wilaya")}
            {required && <span className="text-destructive ms-0.5">*</span>}
          </Label>
        )}
        <Select
          value={wilaya}
          onValueChange={handleWilayaChange}
          disabled={disabled}
        >
          <SelectTrigger
            className={triggerClass}
            id={wilayaTriggerId}
            aria-describedby={wilayaAriaDescribedby}
          >
            <SelectValue placeholder={t("orders.form.wilayaPlaceholder")} />
          </SelectTrigger>
          <SelectContent position="popper" className="max-h-60 w-(--radix-select-trigger-width)">
            {wilayas.map((w) => (
              <SelectItem key={w.code} value={w.name}>
                {w.code.toString().padStart(2, "0")} — {localizeName(w)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        {showLabels && (
          <Label className={labelClass} htmlFor={communeTriggerId}>
            {communeLabel ?? t("orders.commune")}
            {required && <span className="text-destructive ms-0.5">*</span>}
          </Label>
        )}
        <Select
          value={resolvedCommune}
          onValueChange={handleCommuneSelect}
          disabled={disabled || !wilaya}
        >
          <SelectTrigger
            className={triggerClass}
            id={communeTriggerId}
            aria-describedby={communeAriaDescribedby}
          >
            <SelectValue
              placeholder={
                wilaya
                  ? t("orders.form.selectCommunePlaceholder")
                  : t("orders.form.chooseWilayaFirst")
              }
            />
          </SelectTrigger>
          <SelectContent position="popper" className="max-h-60 w-(--radix-select-trigger-width)">
            {communesLoading ? (
              <div className="flex items-center justify-center py-4">
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              </div>
            ) : communes.length === 0 ? (
              <div className="py-4 text-center text-sm text-muted-foreground">
                {t("orders.form.noCommunes")}
              </div>
            ) : (
              communes.map((c) => (
                <SelectItem key={c.code} value={c.name}>
                  {localizeName(c)}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
