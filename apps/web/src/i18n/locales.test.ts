import { nativeLanguageName } from "@t3tools/client-runtime/locales";
import { describe, expect, it } from "vite-plus/test";

import { resolveWebLocaleSelection, SUPPORTED_LOCALES } from "./locales";

describe("resolveWebLocaleSelection", () => {
  it.each([
    ["system", ["en-GB"], "en", undefined],
    ["system", ["zh-TW", "en-GB"], "zh-TW", undefined],
    ["system", ["zh-Hant-TW", "en-GB"], "zh-TW", undefined],
    ["system", ["zh-Hant", "en-GB"], "zh-TW", undefined],
    ["system", ["zh_TW", "en-GB"], "zh-TW", undefined],
    ["system", ["zh-TW-u-nu-latn", "en-GB"], "zh-TW", undefined],
    ["system", ["zh-CN", "en-GB"], "zh", undefined],
    ["system", ["zh-Hans", "en-GB"], "zh", undefined],
    ["system", ["zh-HK", "en-GB"], "en", undefined],
    ["system", ["zh-Hant-MO", "ja-JP"], "ja", undefined],
    ["zh-TW", ["en-US"], "zh-TW", "zh-TW"],
    ["zh", ["zh-TW"], "zh", "zh"],
    ["en", ["en-GB"], "en", undefined],
    ["en", ["de-DE"], "en", "en"],
    ["en", ["zh-TW"], "en", "en"],
    ["de", ["en-US"], "de", "de"],
    ["unknown-locale", ["zh-Hant-TW"], "zh-TW", undefined],
  ] as const)("%s with browser languages %j", (language, browserLocales, catalog, formatting) => {
    expect(resolveWebLocaleSelection(language, browserLocales)).toEqual({
      catalogLocale: catalog,
      formattingLocale: formatting,
    });
  });

  it("registers English, Simplified Chinese, and Traditional Chinese (Taiwan) with native names", () => {
    expect(SUPPORTED_LOCALES).toContain("en");
    expect(SUPPORTED_LOCALES).toContain("zh");
    expect(SUPPORTED_LOCALES).toContain("zh-TW");
    expect(nativeLanguageName("en")).toBe("English");
    expect(nativeLanguageName("zh")).toBe("中文（简体）");
    expect(nativeLanguageName("zh-TW")).toBe("繁體中文（台灣）");
  });
});
