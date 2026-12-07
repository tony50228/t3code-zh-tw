import * as NodePath from "@effect/platform-node/NodePath";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import {
  findPlatformEnvVarKeys,
  readPlatformEnvVarSync,
  stripPlatformEnvVars,
} from "@t3tools/shared/officialPathGuard";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as DesktopConfig from "./DesktopConfig.ts";
import * as DesktopEarlyElectronStartup from "./DesktopEarlyElectronStartup.ts";
import * as DesktopEnvironment from "./DesktopEnvironment.ts";
import { buildWslRuntimeInstallScript } from "../wsl/DesktopWslEnvironment.ts";

const makeWindowsEnvironment = (env: Record<string, string | undefined>) =>
  DesktopEnvironment.DesktopEnvironment.pipe(
    Effect.provide(
      DesktopEnvironment.layer({
        dirname: "C:\\app\\resources\\app.asar\\apps\\desktop\\dist-electron",
        homeDirectory: "C:\\Users\\alice",
        platform: "win32",
        processArch: "x64",
        appVersion: "0.1.12",
        appPath: "C:\\app\\resources\\app.asar",
        isPackaged: true,
        resourcesPath: "C:\\app\\resources",
        runningUnderArm64Translation: false,
      }).pipe(
        Layer.provide(
          Layer.mergeAll(NodeServices.layer, NodePath.layerWin32, DesktopConfig.layerTest(env)),
        ),
      ),
    ),
  );

const makePosixEnvironment = (env: Record<string, string | undefined>) =>
  DesktopEnvironment.DesktopEnvironment.pipe(
    Effect.provide(
      DesktopEnvironment.layer({
        dirname: "/app/apps/desktop/dist-electron",
        homeDirectory: "/Users/alice",
        platform: "darwin",
        processArch: "arm64",
        appVersion: "0.1.12",
        appPath: "/app/app.asar",
        isPackaged: true,
        resourcesPath: "/app",
        runningUnderArm64Translation: false,
      }).pipe(
        Layer.provide(
          Layer.mergeAll(NodeServices.layer, NodePath.layerPosix, DesktopConfig.layerTest(env)),
        ),
      ),
    ),
  );

describe("F-04 Windows case-insensitive env lookup & child-env sanitization", () => {
  it.effect(
    "reads upper, lower, mixed, and matching duplicate T3ZH_HOME / T3CODE_HOME on Windows",
    () =>
      Effect.gen(function* () {
        const lower = yield* makeWindowsEnvironment({
          t3zh_home: "D:\\t3zh-lower",
          t3code_home: "D:\\official-lower",
        });
        assert.equal(lower.baseDir, "D:\\t3zh-lower");
        assert.equal(Option.getOrUndefined(lower.ambientOfficialT3Home), "D:\\official-lower");

        const mixed = yield* makeWindowsEnvironment({
          T3zh_Home: "D:\\t3zh-mixed",
          T3Code_Home: "D:\\official-mixed",
        });
        assert.equal(mixed.baseDir, "D:\\t3zh-mixed");
        assert.equal(Option.getOrUndefined(mixed.ambientOfficialT3Home), "D:\\official-mixed");

        const matching = yield* makeWindowsEnvironment({
          T3ZH_HOME: "D:\\t3zh-same",
          t3zh_home: "  D:\\t3zh-same  ",
          T3CODE_HOME: "D:\\official-same",
          t3code_home: "D:\\official-same",
        });
        assert.equal(matching.baseDir, "D:\\t3zh-same");
        assert.equal(Option.getOrUndefined(matching.ambientOfficialT3Home), "D:\\official-same");
      }),
  );

  it.effect("fails closed on conflicting mixed-case T3ZH_HOME or T3CODE_HOME on Windows", () =>
    Effect.gen(function* () {
      const conflictT3zh = yield* makeWindowsEnvironment({
        T3ZH_HOME: "D:\\t3zh-a",
        t3zh_home: "D:\\t3zh-b",
      }).pipe(Effect.flip);
      assert.include(conflictT3zh.message, "T3ZH_HOME");

      const conflictOfficial = yield* makeWindowsEnvironment({
        T3CODE_HOME: "D:\\official-a",
        T3Code_Home: "D:\\official-b",
      }).pipe(Effect.flip);
      assert.include(conflictOfficial.message, "T3CODE_HOME");
    }),
  );

  it.effect("preserves case-sensitive lookup on non-Windows platforms", () =>
    Effect.gen(function* () {
      const env = yield* makePosixEnvironment({
        t3zh_home: "/tmp/ignored-lower",
        t3code_home: "/tmp/ignored-official",
      });
      assert.equal(env.baseDir, "/Users/alice/.t3-zh-tw");
      assert.isTrue(Option.isNone(env.ambientOfficialT3Home));
    }),
  );

  it("strips all case variants of T3CODE_HOME on Windows and preserves non-Windows exact matching", () => {
    const winEnv = {
      T3CODE_HOME: "C:\\official",
      t3code_home: "C:\\official2",
      T3Code_Home: "C:\\official3",
      KEEP_ME: "1",
    };
    const strippedWin = stripPlatformEnvVars(winEnv, ["T3CODE_HOME"], "win32");
    assert.deepEqual(strippedWin, { KEEP_ME: "1" });
    assert.deepEqual(findPlatformEnvVarKeys(winEnv, ["T3CODE_HOME"], "win32"), [
      "T3CODE_HOME",
      "t3code_home",
      "T3Code_Home",
    ]);

    const linuxStripped = stripPlatformEnvVars(winEnv, ["T3CODE_HOME"], "linux");
    assert.deepEqual(linuxStripped, {
      t3code_home: "C:\\official2",
      T3Code_Home: "C:\\official3",
      KEEP_ME: "1",
    });
  });

  it("reads lowercase t3zh_home and fails closed on conflict in DesktopEarlyElectronStartup on Windows", () => {
    const readPaths: Array<string> = [];
    DesktopEarlyElectronStartup.resolveEarlyLinuxPasswordStorePreference({
      env: { t3zh_home: "D:\\early-t3zh" },
      homeDirectory: "C:\\Users\\alice",
      joinPath: (...parts) => parts.join("\\"),
      readFileString: (target) => {
        readPaths.push(target);
        return "{}";
      },
      platform: "win32",
    });
    assert.equal(readPaths[0], "D:\\early-t3zh\\userdata\\desktop-settings.json");

    assert.throws(() =>
      DesktopEarlyElectronStartup.resolveEarlyLinuxPasswordStorePreference({
        env: { T3ZH_HOME: "D:\\a", t3zh_home: "D:\\b" },
        homeDirectory: "C:\\Users\\alice",
        joinPath: (...parts) => parts.join("\\"),
        readFileString: () => "{}",
        platform: "win32",
      }),
    );

    const conflictSync = readPlatformEnvVarSync(
      { T3ZH_HOME: "D:\\a", t3zh_home: "D:\\b" },
      "T3ZH_HOME",
      "win32",
    );
    assert.isFalse(conflictSync.ok);
  });

  it("F-06B: uses .t3-zh-tw/wsl-runtime fallback in DesktopWslEnvironment", () => {
    const script = buildWslRuntimeInstallScript(null, "0.1.12", "abc", null);
    assert.include(script, 'runtime_parent="$HOME/.t3-zh-tw/wsl-runtime"');
    assert.notInclude(script, "$HOME/.t3/wsl-runtime");
  });
});
