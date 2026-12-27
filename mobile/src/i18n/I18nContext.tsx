import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { readSecure, writeSecure } from "@/crypto/keystore";

import { TRANSLATIONS, type Locale } from "./translations";

interface I18nContextValue {
  locale: Locale;
  isRtl: boolean;
  setLocale: (next: Locale) => void;
  t: (key: string) => string;
  formatDzd: (amount: number) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);
const LOCALE_KEY = "sf.mobile.locale";

export function formatDzdAmount(amount: number, locale: Locale): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  const formatted = rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  if (locale === "ar") return `${formatted} دج`;
  return `${formatted} DA`;
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("ar");

  useEffect(() => {
    void (async () => {
      const saved = await readSecure(LOCALE_KEY);
      if (saved === "ar" || saved === "fr" || saved === "en") {
        setLocaleState(saved);
      }
    })();
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    void writeSecure(LOCALE_KEY, next);
  }, []);

  const t = useCallback(
    (key: string): string => TRANSLATIONS[locale][key] ?? TRANSLATIONS.en[key] ?? key,
    [locale],
  );

  const formatDzd = useCallback(
    (amount: number) => formatDzdAmount(amount, locale),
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
