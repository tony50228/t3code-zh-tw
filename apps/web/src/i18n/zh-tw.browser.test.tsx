import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts";
import { msg, T, useGT, useMessages } from "gt-react";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../test/render";
import { __setClientSettingsForTests, persistClientSettingsPatch } from "../hooks/useSettings";
import { I18nProvider } from "./I18nProvider";
import { m } from "./messages";
import { getI18nSnapshot, startI18n, whenLocaleReady } from "./runtime";

const setLanguage = async (language: string) => {
  await persistClientSettingsPatch({ language }, async () => undefined);
  await whenLocaleReady();
};

function Probe() {
  const gt = useGT();
  const resolveMessage = useMessages();
  return (
    <div>
      <div data-testid="language-label">{gt("Language")}</div>
      <div data-testid="system-default">{resolveMessage(msg("System default"))}</div>
      <div data-testid="language-desc">
        <T>System default follows your browser or OS language.</T>
      </div>
      <div data-testid="command-palette" aria-label={gt("Command palette")}>
        {gt("Command palette")}
      </div>
      <div data-testid="settings-section">{gt("Settings · {section}", { section: "Display" })}</div>
      <div data-testid="missing-fallback">
        {gt("Unregistered preview message for {name}", { name: "Phase 1A" })}
      </div>
      <div data-testid="seed-plural">
        {gt("{count, plural, one {{count} file} other {{count} files}}", { count: 1 })}
      </div>
      <div data-testid="missing-plural">
        {gt(
          "{count, plural, one {{count} phase1a-missing-item} other {{count} phase1a-missing-items}}",
          { count: 1 },
        )}
      </div>
    </div>
  );
}

describe("Web zh-TW browser runtime", () => {
  it("switches en -> zh -> zh-TW -> en, handles missing fallback and plural rules, and follows desktop system languages", async () => {
    const previousBridge = window.desktopBridge;
    const previousNavigatorLanguages = Object.getOwnPropertyDescriptor(
      Navigator.prototype,
      "languages",
    );
    try {
      __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, language: "en" });
      startI18n();
      await whenLocaleReady();

      await using screen = await render(
        <I18nProvider>
          <Probe />
        </I18nProvider>,
        // I18nProvider and GT hooks do not depend on router state.
        { router: false },
      );

      await expect.element(screen.getByTestId("language-label")).toHaveTextContent("Language");
      await expect
        .element(screen.getByTestId("command-palette"))
        .toHaveTextContent("Command palette");

      // Switch to Simplified Chinese.
      await setLanguage("zh");
      await expect.element(screen.getByTestId("language-label")).toHaveTextContent("语言");
      await expect.element(screen.getByTestId("system-default")).toHaveTextContent("系统默认");
      expect(getI18nSnapshot().locale).toBe("zh");

      // Switch to Traditional Chinese (Taiwan).
      await setLanguage("zh-TW");
      await expect.element(screen.getByTestId("language-label")).toHaveTextContent("語言");
      await expect.element(screen.getByTestId("system-default")).toHaveTextContent("系統預設");
      await expect
        .element(screen.getByTestId("language-desc"))
        .toHaveTextContent("系統預設會跟隨瀏覽器或作業系統的語言。");
      await expect.element(screen.getByTestId("command-palette")).toHaveTextContent("命令面板");
      await expect
        .element(screen.getByTestId("command-palette"))
        .toHaveAttribute("aria-label", "命令面板");
      await expect
        .element(screen.getByTestId("settings-section"))
        .toHaveTextContent("設定 · Display");
      await expect
        .element(screen.getByTestId("missing-fallback"))
        .toHaveTextContent("Unregistered preview message for Phase 1A");
      expect(document.documentElement.lang).toBe("zh-TW");

      // Translated catalog entry uses zh-TW plural rules (count=0/1/2 select "other").
      expect(
        m(msg("{count, plural, one {{count} file} other {{count} files}}"), { count: 0 }),
      ).toBe("0 個檔案");
      expect(
        m(msg("{count, plural, one {{count} file} other {{count} files}}"), { count: 1 }),
      ).toBe("1 個檔案");
      expect(
        m(msg("{count, plural, one {{count} file} other {{count} files}}"), { count: 2 }),
      ).toBe("2 個檔案");
      await expect.element(screen.getByTestId("seed-plural")).toHaveTextContent("1 個檔案");

      // Missing key falls back to English source with English plural rules (count=1 selects "one").
      expect(
        m(
          msg(
            "{count, plural, one {{count} phase1a-missing-item} other {{count} phase1a-missing-items}}",
          ),
          { count: 1 },
        ),
      ).toBe("1 phase1a-missing-item");
      await expect
        .element(screen.getByTestId("missing-plural"))
        .toHaveTextContent("1 phase1a-missing-item");

      // Switch back to English.
      await setLanguage("en");
      await expect.element(screen.getByTestId("language-label")).toHaveTextContent("Language");
      expect(document.documentElement.lang).toBe("en");

      // Follow system prefers desktopBridge.getPreferredSystemLanguages when navigator.languages is pinned.
      Object.defineProperty(Navigator.prototype, "languages", {
        configurable: true,
        get: () => ["en-US"],
      });
      window.desktopBridge = {
        ...previousBridge,
        getPreferredSystemLanguages: vi.fn(() => ["zh-Hant-TW", "en-US"]),
      } as unknown as NonNullable<Window["desktopBridge"]>;

      await setLanguage("system");
      await expect.element(screen.getByTestId("language-label")).toHaveTextContent("語言");
      expect(getI18nSnapshot().locale).toBe("zh-TW");

      const failingSystemLanguages = vi.fn(() => {
        throw new Error("Desktop system languages are unavailable");
      });
      window.desktopBridge = {
        ...window.desktopBridge,
        getPreferredSystemLanguages: failingSystemLanguages,
      };
      const persist = vi.fn(async () => undefined);

      await persistClientSettingsPatch({ language: "en" }, persist);
      await whenLocaleReady();
      expect(persist).toHaveBeenLastCalledWith(expect.objectContaining({ language: "en" }));
      expect(failingSystemLanguages).not.toHaveBeenCalled();
      expect(getI18nSnapshot()).toMatchObject({ locale: "en", formattingLocale: undefined });

      await persistClientSettingsPatch({ language: "system" }, persist);
      await whenLocaleReady();
      expect(failingSystemLanguages).toHaveBeenCalledTimes(1);
      expect(persist).toHaveBeenLastCalledWith(expect.objectContaining({ language: "system" }));
      await expect.element(screen.getByTestId("language-label")).toHaveTextContent("Language");
    } finally {
      if (previousBridge !== undefined) {
        window.desktopBridge = previousBridge;
      } else {
        delete window.desktopBridge;
      }
      if (previousNavigatorLanguages) {
        Object.defineProperty(Navigator.prototype, "languages", previousNavigatorLanguages);
      }
      await setLanguage("en");
    }
  });
});
