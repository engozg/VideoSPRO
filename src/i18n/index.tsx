import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AiModelCatalogItem, ConversionPreset } from "../types/studio";
import { de } from "./locales/de";
import { en } from "./locales/en";
import { es } from "./locales/es";
import { fr } from "./locales/fr";
import { it } from "./locales/it";
import { tr } from "./locales/tr";
import { SUPPORTED_LOCALES, type Dictionary, type Locale, type TranslationKey } from "./types";

export { SUPPORTED_LOCALES, type Dictionary, type Locale, type TranslationKey };

export const STORAGE_KEY = "videospro_locale";

export const LOCALES_MAP: Record<Locale, Dictionary> = {
  tr,
  en,
  de,
  fr,
  es,
  it,
};

function isLocale(value: string | null | undefined): value is Locale {
  return value === "tr" || value === "en" || value === "de" || value === "fr" || value === "es" || value === "it";
}

export function detectInitialLocale(): Locale {
  try {
    const stored = typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_KEY) : null;
    if (isLocale(stored)) return stored;
  } catch {
    // localStorage erişilemiyorsa sistem diline geç
  }

  if (import.meta.env.MODE === "test") {
    return "tr";
  }

  if (typeof navigator !== "undefined") {
    const candidates = navigator.languages?.length ? navigator.languages : [navigator.language];
    for (const lang of candidates) {
      const prefix = lang?.slice(0, 2).toLowerCase();
      if (isLocale(prefix)) return prefix;
    }
  }

  return "tr";
}

export type TranslateFn = (key: TranslationKey, vars?: Record<string, string | number>) => string;

export function translate(
  locale: Locale,
  key: TranslationKey,
  vars?: Record<string, string | number>
): string {
  const dict = LOCALES_MAP[locale] ?? LOCALES_MAP.tr;
  let text = dict[key] ?? LOCALES_MAP.tr[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: TranslateFn;
}

const defaultTranslate: TranslateFn = (key, vars) => translate("tr", key, vars);

const I18nContext = createContext<I18nContextValue>({
  locale: "tr",
  setLocale: () => {},
  t: defaultTranslate,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => detectInitialLocale());

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Depolama kapalıysa sessizce geç
    }
  }, []);

  const t = useCallback<TranslateFn>((key, vars) => translate(locale, key, vars), [locale]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = t("app.windowTitle");
  }, [locale, t]);

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export function localizePreset(preset: ConversionPreset, t: TranslateFn): ConversionPreset {
  const nameKey = `preset.${preset.id}.name` as TranslationKey;
  const descKey = `preset.${preset.id}.desc` as TranslationKey;
  const catKey = `preset.cat.${preset.category}` as TranslationKey;
  return {
    ...preset,
    name: nameKey in LOCALES_MAP.tr ? t(nameKey) : preset.name,
    description: descKey in LOCALES_MAP.tr ? t(descKey) : preset.description,
    category: catKey in LOCALES_MAP.tr ? t(catKey) : preset.category,
  };
}

export function localizeCatalogItem(item: AiModelCatalogItem, t: TranslateFn): AiModelCatalogItem {
  const nameKey = `catalog.${item.id}.name` as TranslationKey;
  const descKey = `catalog.${item.id}.desc` as TranslationKey;
  return {
    ...item,
    name: nameKey in LOCALES_MAP.tr ? t(nameKey) : item.name,
    description: descKey in LOCALES_MAP.tr ? t(descKey) : item.description,
  };
}
