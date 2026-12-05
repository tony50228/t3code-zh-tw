import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { msg } from "gt-i18n";

import * as ElectronApp from "../electron/ElectronApp.ts";
import { applyLanguage, m, onLocaleChange } from "./messages.ts";
import enCatalog from "./translations/en.json" with { type: "json" };
import zhTwCatalog from "./translations/zh-TW.json" with { type: "json" };

const REPRESENTATIVE_DESKTOP_ZH_TW: Readonly<Record<string, string>> = {
  "83506e64878b7b48": "檔案",
  "0c753e71e2dca0d0": "設定…",
  a4bf583403a4125b: "結束",
};

const INTENTIONAL_KEEP_ENGLISH_KEYS: ReadonlySet<string> = new Set(["b6e5b31255e011c5"]);

function extractIcuVariables(message: string): string[] {
  const names = new Set<string>();
  const pattern = /\{([A-Za-z0-9_]+)(?:\s*,|\s*\})/g;
  for (const match of message.matchAll(pattern)) {
    if (match[1]) names.add(match[1]);
  }
  return [...names].toSorted();
}

const makeElectronAppLayer = (preferredSystemLanguages: ReadonlyArray<string>) =>
  Layer.succeed(ElectronApp.ElectronApp, {
    metadata: Effect.die("unexpected metadata read"),
    name: Effect.succeed("T3 Code"),
    systemLocale: Effect.succeed(preferredSystemLanguages[0] ?? "en-US"),
    preferredSystemLanguages: Effect.succeed(preferredSystemLanguages),
    whenReady: Effect.void,
    requestSingleInstanceLock: Effect.succeed(true),
    quit: Effect.void,
    exit: () => Effect.void,
    relaunch: () => Effect.void,
    setPath: () => Effect.void,
    setName: () => Effect.void,
    setAboutPanelOptions: () => Effect.void,
    setAppUserModelId: () => Effect.void,
    getAppMetrics: Effect.succeed([]),
    setAsDefaultProtocolClient: () => Effect.succeed(true),
    setDesktopName: () => Effect.void,
    setDockIcon: () => Effect.void,
    appendCommandLineSwitch: () => Effect.void,
    onBeforeQuitForUpdate: () => Effect.void,
    removeCommandLineSwitch: () => Effect.void,
    on: () => Effect.void,
  } satisfies ElectronApp.ElectronApp["Service"]);

describe("desktop i18n zh-TW", () => {
  it("keeps desktop zh-TW catalog keys and placeholders aligned with en.json", () => {
    const enRecord = enCatalog as Record<string, string>;
    const zhTwRecord = zhTwCatalog as Record<string, string>;
    const enKeys = Object.keys(enRecord);

    assert.deepStrictEqual(new Set(Object.keys(zhTwRecord)), new Set(enKeys));

    const translatedKeys: string[] = [];
    const untranslatedKeys: string[] = [];
    for (const key of enKeys) {
      assert.strictEqual(typeof zhTwRecord[key], "string");
      assert.deepStrictEqual(
        extractIcuVariables(zhTwRecord[key]!),
        extractIcuVariables(enRecord[key]!),
        key,
      );
      if (zhTwRecord[key] !== enRecord[key]) {
        translatedKeys.push(key);
      } else {
        untranslatedKeys.push(key);
      }
    }

    assert.strictEqual(enKeys.length, 132);
    assert.strictEqual(translatedKeys.length, 131);
    assert.deepStrictEqual(new Set(untranslatedKeys), INTENTIONAL_KEEP_ENGLISH_KEYS);
    assert.strictEqual(zhTwRecord.b6e5b31255e011c5, "OK");
    for (const [key, expected] of Object.entries(REPRESENTATIVE_DESKTOP_ZH_TW)) {
      assert.strictEqual(zhTwRecord[key], expected);
    }
  });

  it.effect("switches across en, zh, zh-TW, and system preferences with English fallback", () =>
    Effect.gen(function* () {
      let notifications = 0;
      const unsubscribe = onLocaleChange(() => {
        notifications += 1;
      });
      yield* Effect.addFinalizer(() => Effect.sync(unsubscribe));

      yield* applyLanguage("en").pipe(Effect.provide(makeElectronAppLayer(["en-US"])));
      const notificationsAfterReset = notifications;

      yield* applyLanguage("zh").pipe(Effect.provide(makeElectronAppLayer(["en-US"])));
      assert.strictEqual(m(msg("File", { $context: "menu bar title" })), "文件");
      assert.strictEqual(m(msg("Settings...")), "设置…");

      yield* applyLanguage("zh-TW").pipe(Effect.provide(makeElectronAppLayer(["en-US"])));
      assert.strictEqual(m(msg("File", { $context: "menu bar title" })), "檔案");
      assert.strictEqual(m(msg("Settings...")), "設定…");
      assert.strictEqual(m(msg("Exit", { $context: "File menu item, quits the app" })), "結束");
      // Translated desktop string with interpolation formats variables in zh-TW.
      assert.strictEqual(m(msg("About {appName}"), { appName: "T3 Code" }), "關於 T3 Code");
      // Missing key falls back to English source and formats variables.
      assert.strictEqual(
        m(msg("Unregistered desktop string {target}"), { target: "Menu" }),
        "Unregistered desktop string Menu",
      );
      // Missing plural key uses English plural rules (count=1 selects "one").
      assert.strictEqual(
        m(msg("{count, plural, one {{count} window} other {{count} windows}}"), { count: "1" }),
        "1 window",
      );

      // System preference respects Taiwan tags and skips unregistered zh-HK.
      yield* applyLanguage("system").pipe(Effect.provide(makeElectronAppLayer(["zh-HK", "en-US"])));
      assert.strictEqual(m(msg("File", { $context: "menu bar title" })), "File");

      yield* applyLanguage("system").pipe(
        Effect.provide(makeElectronAppLayer(["zh-Hant-TW", "en-US"])),
      );
      assert.strictEqual(m(msg("File", { $context: "menu bar title" })), "檔案");

      yield* applyLanguage("en").pipe(Effect.provide(makeElectronAppLayer(["zh-Hant-TW"])));
      assert.strictEqual(m(msg("File", { $context: "menu bar title" })), "File");
      assert.isAbove(notifications, notificationsAfterReset);
    }).pipe(
      Effect.ensuring(applyLanguage("en").pipe(Effect.provide(makeElectronAppLayer(["en-US"])))),
    ),
  );
});
