import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import { assert, describe, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import { resolveServerConfig, type CliServerFlags } from "./config.ts";

const emptyFlags = (overrides: Partial<CliServerFlags> = {}): CliServerFlags => ({
  mode: Option.none(),
  port: Option.none(),
  host: Option.none(),
  baseDir: Option.none(),
  cwd: Option.none(),
  devUrl: Option.none(),
  noBrowser: Option.none(),
  bootstrapFd: Option.none(),
  autoBootstrapProjectFromCwd: Option.none(),
  logWebSocketEvents: Option.none(),
  tailscaleServeEnabled: Option.none(),
  tailscaleServePort: Option.none(),
  lan: Option.none(),
  ...overrides,
});

describe("T3ZH Studio server config isolation & official path guard", () => {
  it.effect("defaults baseDir to ~/.t3-zh-tw and ignores ambient T3CODE_HOME", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3zh-srv-cfg-" });
      const fakeHome = path.join(root, "home");
      const ambientOfficial = path.join(root, "official-home");
      const fakeCwd = path.join(root, "cwd");
      yield* fs.makeDirectory(fakeHome, { recursive: true });
      yield* fs.makeDirectory(fakeCwd, { recursive: true });

      const envLayer = ConfigProvider.layer(
        ConfigProvider.fromEnv({
          env: {
            T3CODE_HOME: ambientOfficial,
          },
        }),
      );
      const hostLayer = Layer.mergeAll(
        Layer.succeed(HostProcess.HomeDirectory, fakeHome),
        Layer.succeed(HostProcess.Environment, {
          APPDATA: path.join(fakeHome, "AppData", "Roaming"),
          T3CODE_HOME: ambientOfficial,
        }),
      );

      const resolved = yield* resolveServerConfig(
        emptyFlags({ cwd: Option.some(fakeCwd), mode: Option.some("desktop") }),
        Option.none(),
      ).pipe(Effect.provide(Layer.mergeAll(envLayer, hostLayer)));

      assert.equal(resolved.baseDir, path.join(fakeHome, ".t3-zh-tw"));
      assert.equal(resolved.stateDir, path.join(fakeHome, ".t3-zh-tw", "userdata"));
    }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeServices.layer, NetService.layer))),
  );

  it.effect("rejects T3ZH_HOME pointing to official .t3 before creating any directory", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3zh-srv-guard-" });
      const fakeHome = path.join(root, "home");
      const officialDotT3 = path.join(fakeHome, ".t3");
      const fakeCwd = path.join(root, "cwd");
      yield* fs.makeDirectory(fakeHome, { recursive: true });
      yield* fs.makeDirectory(fakeCwd, { recursive: true });

      const envLayer = ConfigProvider.layer(
        ConfigProvider.fromEnv({
          env: {
            T3ZH_HOME: officialDotT3,
          },
        }),
      );
      const hostLayer = Layer.mergeAll(
        Layer.succeed(HostProcess.HomeDirectory, fakeHome),
        Layer.succeed(HostProcess.Environment, {
          APPDATA: path.join(fakeHome, "AppData", "Roaming"),
          T3ZH_HOME: officialDotT3,
        }),
      );

      const error = yield* resolveServerConfig(
        emptyFlags({ cwd: Option.some(fakeCwd), mode: Option.some("desktop") }),
        Option.none(),
      ).pipe(Effect.flip, Effect.provide(Layer.mergeAll(envLayer, hostLayer)));

      assert.include(String(error), "overlaps the official T3 Code data path");
      assert.isFalse(yield* fs.exists(officialDotT3));
    }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeServices.layer, NetService.layer))),
  );
});
