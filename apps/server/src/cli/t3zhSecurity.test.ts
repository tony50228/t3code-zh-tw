// @effect-diagnostics nodeBuiltinImport:off - Creates isolated temp directories for negative path guard tests.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Command } from "effect/cli";

import { makeCli } from "../binCli.ts";
import {
  BOOT_SERVICE_LAUNCHD_LABEL,
  BOOT_SERVICE_UNIT_FILE,
  renderBootServiceUnit,
} from "../cloud/bootService.ts";
import { serviceTaskName } from "../serviceLauncher.ts";
import { resolveSafeBaseDir } from "./config.ts";

const runCli = (input: {
  readonly args: ReadonlyArray<string>;
  readonly env?: Record<string, string | undefined>;
  readonly homeDirectory: string;
  readonly platform?: NodeJS.Platform;
}) => {
  const env = input.env ?? {};
  const compact = Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  return Command.runWith(makeCli(), { version: "0.1.12" })(input.args).pipe(
    Effect.provide(
      Layer.mergeAll(
        NodeServices.layer,
        NodeCrypto.layer,
        NetService.layer,
        ConfigProvider.layer(ConfigProvider.fromEnv({ env: compact })),
        Layer.succeed(HostProcess.Environment, env),
        Layer.succeed(HostProcess.HomeDirectory, input.homeDirectory),
        Layer.succeed(HostProcess.Platform, input.platform ?? "win32"),
      ),
    ),
  );
};

describe("F-03, F-04, F-06B CLI safe data-path guard & service isolation", () => {
  it.effect("defaults resolveSafeBaseDir to .t3-zh-tw and rejects official .t3", () =>
    Effect.gen(function* () {
      const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3zh-cli-f03-"));
      try {
        const home = NodePath.join(root, "home");
        NodeFS.mkdirSync(home, { recursive: true });

        const ok = yield* resolveSafeBaseDir({}).pipe(
          Effect.provide(
            Layer.mergeAll(
              NodeServices.layer,
              ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
              Layer.succeed(HostProcess.Environment, {}),
              Layer.succeed(HostProcess.HomeDirectory, home),
              Layer.succeed(HostProcess.Platform, "win32"),
            ),
          ),
        );
        assert.equal(ok.baseDir, NodePath.join(home, ".t3-zh-tw"));

        const err = yield* resolveSafeBaseDir({
          explicitBaseDir: NodePath.join(home, ".t3"),
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              NodeServices.layer,
              ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
              Layer.succeed(HostProcess.Environment, {}),
              Layer.succeed(HostProcess.HomeDirectory, home),
              Layer.succeed(HostProcess.Platform, "win32"),
            ),
          ),
          Effect.flip,
        );
        assert.include(String(err), "T3ZH Studio refused to use");
      } finally {
        NodeFS.rmSync(root, { recursive: true, force: true });
      }
    }),
  );

  it.effect.each([
    { name: "triage", args: ["triage"] },
    { name: "theme show", args: ["theme", "show"] },
    { name: "pair", args: ["pair"] },
    { name: "trace summary", args: ["trace", "summary"] },
    { name: "app", args: ["app"] },
    { name: "browser setup (linux)", args: ["browser", "setup"], platform: "linux" as const },
  ])("F-03: rejects official .t3 in CLI entrypoint $name", ({ args, platform }) =>
    Effect.gen(function* () {
      const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3zh-cli-entry-"));
      try {
        const home = NodePath.join(root, "home");
        const officialDotT3 = NodePath.join(home, ".t3");
        NodeFS.mkdirSync(officialDotT3, { recursive: true });

        const error = yield* runCli({
          args: [...args, "--base-dir", officialDotT3],
          homeDirectory: home,
          platform: platform ?? "win32",
        }).pipe(Effect.flip);

        assert.include(String(error), "T3ZH Studio refused to use");
      } finally {
        NodeFS.rmSync(root, { recursive: true, force: true });
      }
    }),
  );

  it.effect(
    "F-04: handles lowercase t3zh_home / t3code_home and fails closed on Windows conflicts",
    () =>
      Effect.gen(function* () {
        const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3zh-cli-f04-"));
        try {
          const home = NodePath.join(root, "home");
          const customT3zh = NodePath.join(root, "custom-t3zh");
          const ambientOfficial = NodePath.join(root, "ambient-official");
          NodeFS.mkdirSync(home, { recursive: true });

          const lowerOk = yield* resolveSafeBaseDir({}).pipe(
            Effect.provide(
              Layer.mergeAll(
                NodeServices.layer,
                ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
                Layer.succeed(HostProcess.Environment, { t3zh_home: customT3zh }),
                Layer.succeed(HostProcess.HomeDirectory, home),
                Layer.succeed(HostProcess.Platform, "win32"),
              ),
            ),
          );
          assert.equal(lowerOk.baseDir, customT3zh);

          const lowerAmbientConflict = yield* resolveSafeBaseDir({
            explicitBaseDir: ambientOfficial,
          }).pipe(
            Effect.provide(
              Layer.mergeAll(
                NodeServices.layer,
                ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
                Layer.succeed(HostProcess.Environment, { t3code_home: ambientOfficial }),
                Layer.succeed(HostProcess.HomeDirectory, home),
                Layer.succeed(HostProcess.Platform, "win32"),
              ),
            ),
            Effect.flip,
          );
          assert.include(String(lowerAmbientConflict), "T3ZH Studio refused to use");

          const mixedConflict = yield* resolveSafeBaseDir({}).pipe(
            Effect.provide(
              Layer.mergeAll(
                NodeServices.layer,
                ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
                Layer.succeed(HostProcess.Environment, {
                  T3ZH_HOME: customT3zh,
                  t3zh_home: NodePath.join(root, "other-t3zh"),
                }),
                Layer.succeed(HostProcess.HomeDirectory, home),
                Layer.succeed(HostProcess.Platform, "win32"),
              ),
            ),
            Effect.flip,
          );
          assert.include(String(mixedConflict), "conflicting case variants");
        } finally {
          NodeFS.rmSync(root, { recursive: true, force: true });
        }
      }),
  );

  it("F-06B: uses isolated t3zh service identity and T3ZH_HOME in boot service units", () => {
    assert.equal(BOOT_SERVICE_UNIT_FILE, "t3zh.service");
    assert.equal(BOOT_SERVICE_LAUNCHD_LABEL, "io.github.tony50228.t3zhstudio.service");
    assert.equal(serviceTaskName("DOMAIN", "alice"), "t3zh-DOMAIN-alice");
    const unit = renderBootServiceUnit({
      program: ["/usr/local/bin/t3zh", "__service-launcher"],
      baseDir: "/home/alice/.t3-zh-tw",
      logPath: "/home/alice/.t3-zh-tw/userdata/logs/boot-service.log",
      unitPath: "/home/alice/.config/systemd/user/t3zh.service",
    });
    assert.include(unit, "Environment=T3ZH_HOME=/home/alice/.t3-zh-tw");
    assert.notInclude(unit, "T3CODE_HOME");
  });
});
