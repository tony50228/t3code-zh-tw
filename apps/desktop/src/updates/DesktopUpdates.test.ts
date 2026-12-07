import { assert, describe, it } from "@effect/vitest";
import { DesktopUpdateStateSchema } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";

import * as DesktopState from "../app/DesktopState.ts";
import * as DesktopUpdatePolicy from "./DesktopUpdatePolicy.ts";
import * as DesktopUpdates from "./DesktopUpdates.ts";
import { makeHarness } from "./updatesTestHarness.ts";

const encodeUpdateState = Schema.encodeEffect(DesktopUpdateStateSchema);

describe("DesktopUpdates", () => {
  it.effect.each([
    { label: "Windows packaged NSIS", platform: "win32" as const, packageType: undefined },
    { label: "Linux .deb", platform: "linux" as const, packageType: "deb\n" },
    { label: "Linux AppImage", platform: "linux" as const, packageType: undefined },
    { label: "macOS", platform: "darwin" as const, packageType: undefined },
  ])("keeps auto-updates hard-disabled on $label", ({ platform, packageType }) =>
    Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        const desktopState = yield* DesktopState.DesktopState;
        yield* updates.configure;

        const state = yield* updates.getState;
        assert.isFalse(state.enabled);
        assert.equal(state.status, "disabled");
        assert.equal(state.message, DesktopUpdatePolicy.AUTO_UPDATES_HARD_DISABLED_MESSAGE);
        assert.isFalse(yield* Ref.get(desktopState.canInstallUpdates));
        yield* encodeUpdateState(state);
      }),
    ).pipe(Effect.provide(makeHarness({ platform, packageType }).layer)),
  );

  it.effect(
    "ignores T3CODE_DISABLE_AUTO_UPDATE, mock update flags, and managed policy overrides",
    () => {
      const harness = makeHarness({
        env: {
          T3ZH_HOME: `/tmp/t3zh-updates-policy-test-${process.pid}`,
          T3CODE_DISABLE_AUTO_UPDATE: "false",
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

          const configured = yield* updates.getState;
          assert.isFalse(configured.enabled);
          assert.equal(configured.status, "disabled");
          assert.equal(configured.message, DesktopUpdatePolicy.AUTO_UPDATES_HARD_DISABLED_MESSAGE);

          const channelError = yield* updates.setChannel("nightly").pipe(Effect.flip);
          assert.equal(channelError._tag, "DesktopUpdateChannelManagedError");
          assert.equal(harness.checkCount(), 0);
          assert.equal(harness.downloadCount(), 0);
          assert.equal(harness.quitAndInstalls(), 0);
          assert.equal(harness.feedUrls().length, 0);
        }),
      ).pipe(Effect.provide(harness.layer));
    },
  );

  it.effect(
    "refuses manual check, poll check, download, install, and installPrepared without touching ElectronUpdater",
    () => {
      const harness = makeHarness();

      return Effect.scoped(
        Effect.gen(function* () {
          const updates = yield* DesktopUpdates.DesktopUpdates;
          yield* updates.configure;

          const manual = yield* updates.check("manual");
          assert.isFalse(manual.checked);
          assert.equal(manual.state.status, "disabled");

          const poll = yield* updates.check("poll");
          assert.isFalse(poll.checked);
          assert.equal(poll.state.status, "disabled");

          const download = yield* updates.download;
          assert.isFalse(download.accepted);
          assert.isFalse(download.completed);

          const install = yield* updates.install;
          assert.isFalse(install.accepted);
          assert.isFalse(install.completed);

          const prepared = yield* updates.installPrepared("1.2.4");
          assert.isFalse(prepared.accepted);
          assert.isFalse(prepared.completed);
          assert.isFalse(prepared.failed);

          assert.equal(harness.checkCount(), 0);
          assert.equal(harness.downloadCount(), 0);
          assert.equal(harness.quitAndInstalls(), 0);
          assert.equal(harness.feedUrls().length, 0);
        }),
      ).pipe(Effect.provide(harness.layer));
    },
  );
});
