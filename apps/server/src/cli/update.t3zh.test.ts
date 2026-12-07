import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it, vi } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Command } from "effect/cli";
import { HttpClient } from "effect/http";

import { makeCli } from "../binCli.ts";
import { CLI_UPDATE_HARD_DISABLED_MESSAGE, runUpdate } from "./update.ts";

describe("F-06A: CLI t3zh update is hard-disabled", () => {
  it.effect("refuses runUpdate immediately with zero network or filesystem activity", () =>
    Effect.gen(function* () {
      const httpCalled = vi.fn();
      const error = yield* runUpdate({
        baseDir: "/nonexistent/t3zh-home",
        logsDir: "/nonexistent/t3zh-home/userdata/logs",
        databasePath: "/nonexistent/t3zh-home/userdata/statev2.sqlite",
        serverRuntimeStatePath: "/nonexistent/t3zh-home/userdata/server-runtime.json",
        channel: "stable",
        requestedVersion: "9.9.9",
        allowDowngrade: true,
        assumeYes: true,
      }).pipe(
        Effect.provide(
          Layer.succeed(
            HttpClient.HttpClient,
            HttpClient.make(() => {
              httpCalled();
              return Effect.die("unexpected network call");
            }),
          ),
        ),
        Effect.flip,
      );

      assert.include(String(error), CLI_UPDATE_HARD_DISABLED_MESSAGE);
      assert.equal(httpCalled.mock.calls.length, 0);
    }),
  );

  it.effect("refuses CLI update command regardless of flags or release-base-url env", () =>
    Effect.gen(function* () {
      const error = yield* Command.runWith(makeCli(), { version: "0.1.12" })([
        "update",
        "9.9.9",
        "--channel",
        "nightly",
        "--allow-downgrade",
        "--yes",
      ]).pipe(
        Effect.provide(
          Layer.mergeAll(
            NodeServices.layer,
            NodeCrypto.layer,
            NetService.layer,
            ConfigProvider.layer(
              ConfigProvider.fromEnv({
                env: { T3CODE_CLI_RELEASE_BASE_URL: "https://mirror.example.com" },
              }),
            ),
            Layer.succeed(HostProcess.Environment, {
              T3CODE_CLI_RELEASE_BASE_URL: "https://mirror.example.com",
            }),
          ),
        ),
        Effect.flip,
      );

      assert.include(String(error), CLI_UPDATE_HARD_DISABLED_MESSAGE);
    }),
  );
});
