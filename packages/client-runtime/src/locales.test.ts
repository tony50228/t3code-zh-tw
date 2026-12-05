import { describe, expect, it } from "vite-plus/test";

import {
  nativeLanguageName,
  resolveLocale,
  resolveLocaleSelection,
  SYSTEM_LANGUAGE,
} from "./locales.ts";

const WEB_SUPPORTED = ["en", "de", "es", "fr", "ja", "ko", "pt-BR", "ru", "sv", "zh", "zh-TW"];
const WITHOUT_ZH_TW = ["en", "de", "es", "fr", "ja", "ko", "pt-BR", "ru", "sv", "zh"];

describe("nativeLanguageName", () => {
  it("returns native names for registered locales and falls back to the tag itself", () => {
    expect(nativeLanguageName("en")).toBe("English");
    expect(nativeLanguageName("zh")).toBe("中文（简体）");
    expect(nativeLanguageName("zh-TW")).toBe("繁體中文（台灣）");
    expect(nativeLanguageName("xx-YY")).toBe("xx-YY");
  });
});

describe("resolveLocaleSelection", () => {
  it.each([
    ["zh-TW exact", ["zh-TW"], "zh-TW", "zh-TW"],
    ["zh-Hant-TW", ["zh-Hant-TW"], "zh-TW", "zh-Hant-TW"],
    ["regionless zh-Hant", ["zh-Hant"], "zh-TW", "zh-Hant"],
    ["underscore zh_TW", ["zh_TW"], "zh-TW", "zh-TW"],
    ["mixed-case ZH_Hant_tw", ["ZH_Hant_tw"], "zh-TW", "ZH-Hant-tw"],
    ["BCP 47 extension zh-TW-u-nu-latn", ["zh-TW-u-nu-latn"], "zh-TW", "zh-TW-u-nu-latn"],
    [
      "BCP 47 extension zh-Hant-TW-u-ca-roc",
      ["zh-Hant-TW-u-ca-roc"],
      "zh-TW",
      "zh-Hant-TW-u-ca-roc",
    ],
    ["BCP 47 extension zh-Hant-u-nu-latn", ["zh-Hant-u-nu-latn"], "zh-TW", "zh-Hant-u-nu-latn"],
    ["Simplified zh-CN", ["zh-CN"], "zh", "zh-CN"],
    ["Simplified zh_CN", ["zh_CN"], "zh", "zh-CN"],
    ["Simplified zh-Hans", ["zh-Hans"], "zh", "zh-Hans"],
    ["Simplified zh-Hans-CN", ["zh-Hans-CN"], "zh", "zh-Hans-CN"],
    ["Simplified zh-CN-u-nu-latn", ["zh-CN-u-nu-latn"], "zh", "zh-CN-u-nu-latn"],
    ["Regional pt-BR with extension", ["pt-BR-u-ca-gregory"], "pt-BR", "pt-BR-u-ca-gregory"],
    ["Unregistered zh-HK falls through", ["zh-HK", "ja-JP"], "ja", "ja-JP"],
    ["Unregistered zh-Hant-HK falls through", ["zh-Hant-HK", "zh-TW"], "zh-TW", "zh-TW"],
    ["Unregistered zh-MO falls through", ["zh-MO", "de-DE"], "de", "de-DE"],
    [
      "Unregistered zh-Hant-MO with extension falls through",
      ["zh-Hant-MO-u-nu-latn", "en-GB"],
      "en",
      "en-GB",
    ],
    ["Only unregistered HK/MO falls back to default", ["zh-HK", "zh-Hant-MO"], "en", "en"],
    ["Respects system language order", ["fr-FR", "zh-TW"], "fr", "fr-FR"],
    ["Skips unsupported first tag", ["it-IT", "zh-Hant-TW", "ja-JP"], "zh-TW", "zh-Hant-TW"],
  ] as const)(
    "follows system languages for %s",
    (_label, systemLocales, catalogLocale, formattingLocale) => {
      expect(resolveLocaleSelection(SYSTEM_LANGUAGE, systemLocales, WEB_SUPPORTED, "en")).toEqual({
        catalogLocale,
        formattingLocale,
      });
    },
  );

  it("prefers an explicit supported language over system locales", () => {
    expect(resolveLocaleSelection("zh-TW", ["en-US", "zh-CN"], WEB_SUPPORTED, "en")).toEqual({
      catalogLocale: "zh-TW",
      formattingLocale: "zh-TW",
    });
    expect(resolveLocaleSelection("zh", ["zh-TW"], WEB_SUPPORTED, "en")).toEqual({
      catalogLocale: "zh",
      formattingLocale: "zh",
    });
    expect(resolveLocaleSelection("en", ["zh-Hant-TW"], WEB_SUPPORTED, "en")).toEqual({
      catalogLocale: "en",
      formattingLocale: "en",
    });
  });

  it("prefers exact supported matches over broader Traditional Chinese mappings", () => {
    const withZhHk = [...WEB_SUPPORTED, "zh-HK"];
    expect(resolveLocale(SYSTEM_LANGUAGE, ["zh-HK", "en-US"], withZhHk, "en")).toBe("zh-HK");
    expect(resolveLocale(SYSTEM_LANGUAGE, ["zh-Hant-HK", "en-US"], withZhHk, "en")).toBe("zh-HK");

    const withZhHant = [...WEB_SUPPORTED, "zh-Hant"];
    expect(resolveLocale(SYSTEM_LANGUAGE, ["zh-Hant", "en-US"], withZhHant, "en")).toBe("zh-Hant");
  });

  it("treats unknown or empty language preferences like system fallback", () => {
    expect(resolveLocale("", ["zh-Hant-TW"], WEB_SUPPORTED, "en")).toBe("zh-TW");
    expect(resolveLocale("xx-YY", ["zh-TW"], WEB_SUPPORTED, "en")).toBe("zh-TW");
    expect(resolveLocale("xx-YY", ["it-IT"], WEB_SUPPORTED, "en")).toBe("en");
  });

  it("keeps Simplified Chinese separate for callers that have not registered zh-TW", () => {
    expect(resolveLocale(SYSTEM_LANGUAGE, ["zh-TW", "en-GB"], WITHOUT_ZH_TW, "en")).toBe("en");
    expect(resolveLocale(SYSTEM_LANGUAGE, ["zh-Hant-TW", "ja-JP"], WITHOUT_ZH_TW, "en")).toBe("ja");
    expect(resolveLocale(SYSTEM_LANGUAGE, ["zh-Hant", "de-DE"], WITHOUT_ZH_TW, "en")).toBe("de");
    expect(resolveLocale("zh-TW", ["en-GB"], WITHOUT_ZH_TW, "en")).toBe("en");
    expect(resolveLocale(SYSTEM_LANGUAGE, ["zh-CN", "en-US"], WITHOUT_ZH_TW, "en")).toBe("zh");
    expect(resolveLocale(SYSTEM_LANGUAGE, ["zh-Hans"], WITHOUT_ZH_TW, "en")).toBe("zh");
  });
});
