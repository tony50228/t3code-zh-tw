import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as DesktopManagedPolicy from "../app/DesktopManagedPolicy.ts";
import * as DesktopUpdatePolicy from "./DesktopUpdatePolicy.ts";
import * as DesktopUpdates from "./DesktopUpdates.ts";
import { makeHarness } from "./updatesTestHarness.ts";

describe("T3ZH Studio auto-update hard disablement", () => {
  it.effect("ignores DesktopManagedPolicy feedUrl and forces updates mode off", () =>
    Effect.gen(function* () {
      const policy = yield* DesktopUpdatePolicy.DesktopUpdatePolicy;
      assert.equal(policy.mode, "off");
      assert.isUndefined(policy.feedUrl);
      assert.isFalse(policy.allowNightly);
      assert.equal(policy.message, DesktopUpdatePolicy.AUTO_UPDATES_HARD_DISABLED_MESSAGE);
    }).pipe(
      Effect.provide(
        DesktopUpdatePolicy.layer.pipe(
          Layer.provide(
            DesktopManagedPolicy.layerTest({
              schemaVersion: 1,
              organization: "Example Corp",
              limits: {
                updates: {
                  mode: "auto",
                  feedUrl: "https://updates.example.com/feed",
                  allowNightly: true,
                },
              },
            }),
          ),
        ),
      ),
    ),
  );

  it.effect(
    "blocks configure, check, download, install, installPrepared, and setChannel without calling ElectronUpdater",
    () => {
      const harness = makeHarness({
        env: {
          T3ZH_HOME: `/tmp/t3zh-updates-disabled-test-${process.pid}`,
          T3CODE_DESKTOP_MOCK_UPDATES: "true",
        },
        policy: {
          mode: "auto",
          feedUrl: "https://updates.example.com/feed",
          allowNightly: true,
          message: null,
        },
      });
      return Effect.scoped(
        Effect.gen(function* () {
          const updates = yield* DesktopUpdates.DesktopUpdates;

          yield* updates.configure;

          const initial = yield* updates.getState;
          assert.isFalse(initial.enabled);
          assert.equal(initial.status, "disabled");
          assert.equal(initial.message, DesktopUpdatePolicy.AUTO_UPDATES_HARD_DISABLED_MESSAGE);

          const checkResult = yield* updates.check("manual");
          assert.isFalse(checkResult.checked);
          assert.equal(checkResult.state.status, "disabled");

          const downloadResult = yield* updates.download;
          assert.isFalse(downloadResult.accepted);
          assert.isFalse(downloadResult.completed);

          const installResult = yield* updates.install;
          assert.isFalse(installResult.accepted);
          assert.isFalse(installResult.completed);

          const preparedResult = yield* updates.installPrepared("9.9.9");
          assert.isFalse(preparedResult.accepted);
          assert.isFalse(preparedResult.completed);
          assert.isFalse(preparedResult.failed);

          const channelError = yield* updates.setChannel("nightly").pipe(Effect.flip);
          assert.equal(channelError._tag, "DesktopUpdateChannelManagedError");

          assert.equal(harness.checkCount(), 0);
          assert.equal(harness.downloadCount(), 0);
          assert.equal(harness.quitAndInstalls(), 0);
          assert.equal(harness.feedUrls().length, 0);
        }).pipe(Effect.provide(harness.layer)),
      );
    },
  );
});
