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

const INCREMENTAL_REPRESENTATIVE_ZH_TW: Readonly<Record<string, string>> = {
  cbcae4b40060acdb: "正在與此環境配對",
  edf393ff951b533a: "歡迎使用 T3 Code",
  "7f1520773b596b7a": "{count, plural, other {已匯入 {count} 個對話串}}",
  a6ec9f054ea34962: "色彩與主題",
  "8d7f3714a5b7e094": "玻璃不透明度",
  "9a7d2f935254da1f": "新增專案以開始您的第一個對話串。",
  "282c2a1c64ead62d": "檢出 {term, select, mr {Merge Request} cr {變更請求} other {Pull Request}}",
  "030b98b5a873a78a": "工作樹已就緒",
  "8aa6404c8018ea67": "T3 Code 首頁",
  "2eb493c9e7a5fe9a": "將 Pull Request 連結至對話串",
  "9d9d32b401d2931a": "{count, plural, other {{count} 個終端機程序執行中}}",
};

const MIN_TRANSLATED_KEYS = 405;

const FORBIDDEN_SIMPLIFIED_TERMS = [
  "默認",
  "設置",
  "文件夾",
  "信息",
  "軟件",
  "硬件",
  "進程",
  "服務器",
  "內存",
  "寬帶",
  "網絡",
  "回車",
  "鼠標",
  "光標",
  "粘貼",
  "剪切",
  "打印",
  "菜單",
  "窗口",
  "鏈接",
  "緩存",
  "數據庫",
  "字符串",
  "字符",
  "字節",
  "正則表達式",
  "加載",
  "卸載",
  "交互",
] as const;

function hasUnescapedPluralHash(message: string): boolean {
  const withoutEscapedLiterals = message.replaceAll("''", "").replaceAll(/'[^']*'/g, "");
  return withoutEscapedLiterals.includes("#");
}

function findForbiddenTerms(enValue: string, zhTwValue: string): string[] {
  const found: string[] = [];
  for (const term of FORBIDDEN_SIMPLIFIED_TERMS) {
    if (zhTwValue.includes(term)) found.push(term);
  }
  if (zhTwValue.includes("登錄") && !/(登錄檔|登錄編輯程式|登錄機碼)/.test(zhTwValue)) {
    found.push("登錄");
  }
  if (
    zhTwValue.includes("項目") &&
    /\bprojects?\b/i.test(enValue) &&
    !/\bitems?\b/i.test(enValue)
  ) {
    found.push("項目");
  }
  if (
    zhTwValue.includes("文件") &&
    /\bfiles?\b/i.test(enValue) &&
    !/\b(doc|docs|document|documents|documentation)\b/i.test(enValue)
  ) {
    found.push("文件");
  }
  return found;
}

function collectIcuVariablesInto(message: string, names: Set<string>): void {
  let i = 0;
  while (i < message.length) {
    const ch = message[i];
    if (ch === "'") {
      if (message[i + 1] === "'") {
        i += 2;
        continue;
      }
      if (message[i + 1] === "{" || message[i + 1] === "}" || message[i + 1] === "#") {
        const nextQuote = message.indexOf("'", i + 1);
        i = nextQuote === -1 ? message.length : nextQuote + 1;
        continue;
      }
      i += 1;
      continue;
    }
    if (ch !== "{") {
      i += 1;
      continue;
    }
    // Parse ICU argument `{name}` or `{name, type, ...}`
    let depth = 1;
    let j = i + 1;
    while (j < message.length && depth > 0) {
      if (message[j] === "'") {
        if (message[j + 1] === "'") {
          j += 2;
          continue;
        }
        if (message[j + 1] === "{" || message[j + 1] === "}" || message[j + 1] === "#") {
          const nq = message.indexOf("'", j + 1);
          j = nq === -1 ? message.length : nq + 1;
          continue;
        }
        j += 1;
        continue;
      }
      if (message[j] === "{") depth += 1;
      else if (message[j] === "}") depth -= 1;
      j += 1;
    }
    const inner = message.slice(i + 1, j - 1);
    const headerMatch = /^\s*([A-Za-z0-9_]+)\s*(?:,\s*([A-Za-z]+)\s*(?:,([\s\S]*))?)?$/.exec(inner);
    if (headerMatch?.[1]) {
      names.add(headerMatch[1]);
      const argType = headerMatch[2];
      const rest = headerMatch[3];
      if (rest && (argType === "plural" || argType === "select" || argType === "selectordinal")) {
        // Recurse into each branch `{...}` body, not the branch keyword itself.
        let k = 0;
        while (k < rest.length) {
          if (rest[k] === "{") {
            let bDepth = 1;
            let bEnd = k + 1;
            while (bEnd < rest.length && bDepth > 0) {
              if (rest[bEnd] === "'") {
                if (rest[bEnd + 1] === "'") {
                  bEnd += 2;
                  continue;
                }
                if (rest[bEnd + 1] === "{" || rest[bEnd + 1] === "}" || rest[bEnd + 1] === "#") {
                  const nq = rest.indexOf("'", bEnd + 1);
                  bEnd = nq === -1 ? rest.length : nq + 1;
                  continue;
                }
                bEnd += 1;
                continue;
              }
              if (rest[bEnd] === "{") bDepth += 1;
              else if (rest[bEnd] === "}") bDepth -= 1;
              bEnd += 1;
            }
            collectIcuVariablesInto(rest.slice(k + 1, bEnd - 1), names);
            k = bEnd;
          } else {
            k += 1;
          }
        }
      }
    }
    i = j;
  }
}

function extractIcuVariables(message: string): string[] {
  const names = new Set<string>();
  collectIcuVariablesInto(message, names);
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
      const isTranslated = JSON.stringify(zhTwValue) !== JSON.stringify(enValue);
      if (isTranslated) {
        translatedKeys.push(key);
      }

      if (typeof enValue === "string") {
        expect(typeof zhTwValue).toBe("string");
        const zhTwText = zhTwValue as string;
        expect(extractIcuVariables(zhTwText)).toEqual(extractIcuVariables(enValue));
        if (enValue.includes(", plural,")) {
          pluralEntryCount += 1;
          expect(zhTwText).toContain(", plural,");
          if (isTranslated) {
            expect(hasUnescapedPluralHash(zhTwText)).toBe(false);
          }
        }
        if (isTranslated) {
          expect(findForbiddenTerms(enValue, zhTwText)).toEqual([]);
        }
      } else {
        markupEntryCount += 1;
        expect(collectMarkupSignature(zhTwValue)).toEqual(collectMarkupSignature(enValue));
      }
    }

    expect(translatedKeys.length).toBeGreaterThanOrEqual(MIN_TRANSLATED_KEYS);
    for (const [key, expected] of Object.entries(REPRESENTATIVE_ZH_TW)) {
      expect(zhTwRecord[key]).toBe(expected);
    }
    for (const [key, expected] of Object.entries(INCREMENTAL_REPRESENTATIVE_ZH_TW)) {
      expect(zhTwRecord[key]).toBe(expected);
    }
    expect(markupEntryCount).toBeGreaterThan(0);
    expect(pluralEntryCount).toBeGreaterThan(0);
  });
});

describe("extractIcuVariables", () => {
  it("extracts variables from valid nested ICU plural and select structures", () => {
    const en =
      "{role, select, admin {{count, plural, one {{user} approved {count} item} other {{user} approved {count} items}}} other {{user} requested review}}";
    const zh =
      "{role, select, admin {{count, plural, other {{user} 已核准 {count} 個項目}}} other {{user} 已請求審查}}";

    expect(extractIcuVariables(en)).toEqual(["count", "role", "user"]);
    expect(extractIcuVariables(zh)).toEqual(extractIcuVariables(en));
  });

  it("matches English singular/plural branches against Chinese single other branch", () => {
    const en = "{textTurns, plural, one {turn} other {{textTurns} turns}}";
    const zh = "{textTurns, plural, other {{textTurns} 個回合}}";

    expect(extractIcuVariables(en)).toEqual(["textTurns"]);
    expect(extractIcuVariables(zh)).toEqual(extractIcuVariables(en));
  });

  it("does not treat English possessive apostrophes as ICU quote escapes", () => {
    const en = "Check the project's {changeRequest} status before merging {branch}.";
    const zh = "合併 {branch} 前，請先檢查專案的 {changeRequest} 狀態。";

    expect(extractIcuVariables(en)).toEqual(["branch", "changeRequest"]);
    expect(extractIcuVariables(zh)).toEqual(extractIcuVariables(en));
  });

  it("extracts variables from multi-branch select without treating branch keys as variables", () => {
    const en =
      "Checkout {term, select, mr {Merge Request {number}} cr {change request {number}} other {Pull Request {number}}}";
    const zh =
      "檢出 {term, select, mr {Merge Request {number}} cr {變更請求 {number}} other {Pull Request {number}}}";

    expect(extractIcuVariables(en)).toEqual(["number", "term"]);
    expect(extractIcuVariables(zh)).toEqual(extractIcuVariables(en));
  });

  it("ignores ICU escaped brace literals while keeping real variables", () => {
    const en = "Use '{notAVar}' as literal syntax for {realVar}.";
    const zh = "將 '{notAVar}' 作為 {realVar} 的字面語法。";

    expect(extractIcuVariables(en)).toEqual(["realVar"]);
    expect(extractIcuVariables(zh)).toEqual(["realVar"]);
  });

  it("detects missing variables as a mismatch", () => {
    const en = "Connected {host} on port {port}.";
    const zhMissing = "已連線至 {host}。";

    expect(extractIcuVariables(zhMissing)).not.toEqual(extractIcuVariables(en));
  });

  it("detects extra unknown variables as a mismatch", () => {
    const en = "Connected to {host}.";
    const zhExtra = "已連線至 {host}（{region}）。";

    expect(extractIcuVariables(zhExtra)).not.toEqual(extractIcuVariables(en));
  });

  it("detects renamed plural variables as a mismatch", () => {
    const en = "{count, plural, one {{count} thread} other {{count} threads}}";
    const zhRenamed = "{total, plural, other {{total} 個對話串}}";

    expect(extractIcuVariables(zhRenamed)).not.toEqual(extractIcuVariables(en));
  });

  it("detects unclosed brace arguments as a mismatch", () => {
    const en = "Signed in as {user}";
    const zhUnclosed = "已以 {user 登入";

    expect(extractIcuVariables(zhUnclosed)).not.toEqual(extractIcuVariables(en));
  });

  it("detects accidentally single-quoted variables as a mismatch", () => {
    const en = "Deleted ''{user}'' from workspace.";
    const zhBrokenQuote = "已從工作區刪除 '{user}'。";

    expect(extractIcuVariables(en)).toEqual(["user"]);
    expect(extractIcuVariables(zhBrokenQuote)).toEqual([]);
    expect(extractIcuVariables(zhBrokenQuote)).not.toEqual(extractIcuVariables(en));
  });
});
