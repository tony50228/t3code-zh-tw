export const SYSTEM_LANGUAGE = "system";

// Shown in their own language so a user can find theirs from any UI language.
const NATIVE_LANGUAGE_NAMES: Readonly<Record<string, string>> = {
  en: "English",
  de: "Deutsch",
  es: "Español",
  fr: "Français",
  ja: "日本語",
  ko: "한국어",
  "pt-BR": "Português (Brasil)",
  ru: "Русский",
  sv: "Svenska",
  zh: "中文（简体）",
  "zh-TW": "繁體中文（台灣）",
};

export function nativeLanguageName(locale: string): string {
  return NATIVE_LANGUAGE_NAMES[locale] ?? locale;
}

function findSupportedLocale(target: string, supported: ReadonlyArray<string>): string | undefined {
  return supported.find((locale) => locale.toLowerCase() === target);
}

function stripBcp47Extensions(subtags: ReadonlyArray<string>): ReadonlyArray<string> {
  const extensionStart = subtags.findIndex((part) => part.length === 1);
  return extensionStart === -1 ? subtags : subtags.slice(0, extensionStart);
}

function matchSupportedLocale(tag: string, supported: ReadonlyArray<string>): string | undefined {
  const normalized = tag.trim().replaceAll("_", "-").toLowerCase();
  if (!normalized) return undefined;

  const exact = findSupportedLocale(normalized, supported);
  if (exact) return exact;

  const core = stripBcp47Extensions(normalized.split("-").filter(Boolean));
  if (core.length === 0) return undefined;
  const exactCore = findSupportedLocale(core.join("-"), supported);
  if (exactCore) return exactCore;

  const [language, ...rest] = core;
  if (language === "zh") {
    const script = rest.find((part) => /^[a-z]{4}$/.test(part));
    const region = rest.find((part) => /^[a-z]{2}$|^\d{3}$/.test(part));
    const isTraditional =
      script === "hant" ||
      (script === undefined && (region === "tw" || region === "hk" || region === "mo"));
    if (isTraditional) {
      if (region) {
        const regional = findSupportedLocale(`zh-${region}`, supported);
        if (regional) return regional;
      }
      if (region === "tw" || (script === "hant" && region === undefined)) {
        return findSupportedLocale("zh-tw", supported);
      }
      // Our `zh` is Simplified; unregistered Traditional regions (e.g. zh-HK/zh-MO) fall through.
      return undefined;
    }
  }

  return findSupportedLocale(language!, supported);
}

/** Saved setting to active locale; "system" and unknown values follow the host's languages. */
export function resolveLocale(
  language: string,
  systemLocales: ReadonlyArray<string>,
  supported: ReadonlyArray<string>,
  fallback: string,
): string {
  return resolveLocaleSelection(language, systemLocales, supported, fallback).catalogLocale;
}

/** Keep the matching system tag for regional formats while loading a supported catalog. */
export function resolveLocaleSelection(
  language: string,
  systemLocales: ReadonlyArray<string>,
  supported: ReadonlyArray<string>,
  fallback: string,
): { readonly catalogLocale: string; readonly formattingLocale: string } {
  if (supported.includes(language)) return { catalogLocale: language, formattingLocale: language };
  for (const tag of systemLocales) {
    const match = matchSupportedLocale(tag, supported);
    if (match) return { catalogLocale: match, formattingLocale: tag.trim().replaceAll("_", "-") };
  }
  return { catalogLocale: fallback, formattingLocale: fallback };
}
