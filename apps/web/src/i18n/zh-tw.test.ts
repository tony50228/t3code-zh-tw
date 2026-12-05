import { describe, expect, it } from "vite-plus/test";

import enCatalog from "./translations/en.json";
import zhTwCatalog from "./translations/zh-TW.json";

const REPRESENTATIVE_ZH_TW: Readonly<Record<string, string>> = {
  "2c1c93a646bbea6e": "語言",
  "7eed14b9c7fd7661": "系統預設",
  "72c7fda6ae301e6d": "系統預設會跟隨瀏覽器或作業系統的語言。",
  f9153168b50dcc15: "命令面板",
  "60e47b3da5901619": "設定 · {section}",
};

function extractIcuVariables(message: string): string[] {
  const names = new Set<string>();
  const pattern = /\{([A-Za-z0-9_]+)(?:\s*,|\s*\})/g;
  for (const match of message.matchAll(pattern)) {
    if (match[1]) names.add(match[1]);
  }
  return [...names].toSorted();
}

function collectMarkupSignature(node: unknown): unknown {
  if (typeof node === "string") return "text";
  if (Array.isArray(node)) return node.map(collectMarkupSignature);
  if (node && typeof node === "object") {
    const record = node as Record<string, unknown>;
    return {
      ...(typeof record.t === "string" ? { t: record.t } : {}),
      ...(typeof record.i === "number" ? { i: record.i } : {}),
      ...(typeof record.k === "string" ? { k: record.k } : {}),
      ...(typeof record.v === "string" ? { v: record.v } : {}),
      ...("c" in record ? { c: collectMarkupSignature(record.c) } : {}),
      ...("p" in record ? { p: record.p } : {}),
    };
  }
  return node;
}

describe("Web zh-TW catalog", () => {
  it("matches en.json keys, keeps representative translations, and preserves placeholders, plurals, and markup", () => {
    const enRecord = enCatalog as Record<string, unknown>;
    const zhTwRecord = zhTwCatalog as Record<string, unknown>;
    const enKeys = Object.keys(enRecord);
    const zhTwKeys = Object.keys(zhTwRecord);

    expect(new Set(zhTwKeys)).toEqual(new Set(enKeys));

    const translatedKeys: string[] = [];
    let markupEntryCount = 0;
    let pluralEntryCount = 0;

    for (const key of enKeys) {
      const enValue = enRecord[key];
      const zhTwValue = zhTwRecord[key];
      if (JSON.stringify(zhTwValue) !== JSON.stringify(enValue)) {
        translatedKeys.push(key);
      }

      if (typeof enValue === "string") {
        expect(typeof zhTwValue).toBe("string");
        expect(extractIcuVariables(zhTwValue as string)).toEqual(extractIcuVariables(enValue));
        if (enValue.includes(", plural,")) {
          pluralEntryCount += 1;
          expect(zhTwValue as string).toContain(", plural,");
        }
      } else {
        markupEntryCount += 1;
        expect(collectMarkupSignature(zhTwValue)).toEqual(collectMarkupSignature(enValue));
      }
    }

    expect(new Set(translatedKeys)).toEqual(new Set(Object.keys(REPRESENTATIVE_ZH_TW)));
    for (const [key, expected] of Object.entries(REPRESENTATIVE_ZH_TW)) {
      expect(zhTwRecord[key]).toBe(expected);
    }
    expect(markupEntryCount).toBeGreaterThan(0);
    expect(pluralEntryCount).toBeGreaterThan(0);
  });
});
