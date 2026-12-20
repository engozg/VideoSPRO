import type { tr } from "./locales/tr";

export type Locale = "tr" | "en" | "de" | "fr" | "es" | "it";

export type TranslationKey = keyof typeof tr;

export type Dictionary = Record<TranslationKey, string>;

export const SUPPORTED_LOCALES: ReadonlyArray<{
  code: Locale;
  label: string;
  nativeName: string;
}> = [
  { code: "tr", label: "TR", nativeName: "Türkçe" },
  { code: "en", label: "EN", nativeName: "English" },
  { code: "de", label: "DE", nativeName: "Deutsch" },
  { code: "fr", label: "FR", nativeName: "Français" },
  { code: "es", label: "ES", nativeName: "Español" },
  { code: "it", label: "IT", nativeName: "Italiano" },
];
