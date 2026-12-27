import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { I18nManager } from "react-native";

import { readUiPref, writeUiPref } from "@/storage/db";

import { TRANSLATIONS, type Locale } from "./translations";

interface I18nContextValue {
  locale: Locale;
  isRtl: boolean;
  setLocale: (next: Locale) => void;
  t: (key: string) => string;
  formatDzd: (amount: number | null) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);
const LOCALE_KEY = "sf.mobile.locale";

export function formatDzdAmount(amount: number | null, locale: Locale): string {
  if (amount === null || !Number.isFinite(amount)) return "—";
  const rounded = Math.round(amount);
  const formatted = rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  if (locale === "ar") return `${formatted} دج`;
  return `${formatted} DA`;
}

function syncNativeRtl(nextLocale: Locale): void {
  try {
    const shouldRtl = nextLocale === "ar";
    if (typeof I18nManager?.allowRTL === "function") {
      I18nManager.allowRTL(true);
    }
    if (typeof I18nManager?.forceRTL === "function" && I18nManager.isRTL !== shouldRtl) {
      I18nManager.forceRTL(shouldRtl);
    }
  } catch {
    // Safe no-op in non-native environments
  }
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("ar");

  useEffect(() => {
    void (async () => {
      const saved = await readUiPref(LOCALE_KEY);
      if (saved === "ar" || saved === "fr" || saved === "en") {
        setLocaleState(saved);
        syncNativeRtl(saved);
      } else {
        syncNativeRtl("ar");
      }
    })();
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    syncNativeRtl(next);
    void writeUiPref(LOCALE_KEY, next);
  }, []);

  const t = useCallback(
    (key: string): string => TRANSLATIONS[locale][key] ?? TRANSLATIONS.en[key] ?? key,
    [locale],
  );

  const formatDzd = useCallback(
    (amount: number | null) => formatDzdAmount(amount, locale),
    [locale],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      isRtl: locale === "ar",
      setLocale,
      t,
      formatDzd,
    }),
    [locale, setLocale, t, formatDzd],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider");
  return ctx;
}
