// @effect-diagnostics nodeBuiltinImport:off -- reads static NSIS script synchronously in unit test.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import {
  createBuildConfig,
  resolveDesktopProductName,
  resolveGitHubPublishConfig,
} from "./build-desktop-artifact.ts";

describe("T3ZH Studio Windows desktop artifact configuration", () => {
  it("resolves T3ZH Studio product name and never T3 Code", () => {
    assert.equal(resolveDesktopProductName("0.1.12"), "T3ZH Studio");
    assert.equal(resolveDesktopProductName("0.1.12-nightly.20261207.1"), "T3ZH Studio (Nightly)");
  });

  it.effect(
    "forces publish: null even when GITHUB_REPOSITORY and T3CODE_DESKTOP_UPDATE_REPOSITORY are set",
    () =>
      Effect.gen(function* () {
        const ghPublish = yield* resolveGitHubPublishConfig("latest");
        assert.isUndefined(ghPublish);

        const config = yield* createBuildConfig(
          "win",
          "nsis",
          "0.1.12",
          false,
          true,
          3000,
          undefined,
          false,
          "x64",
        );

        assert.equal(config.appId, "io.github.tony50228.t3zhstudio");
        assert.equal(config.productName, "T3ZH Studio");
        assert.equal(config.artifactName, "T3ZH-Studio-${version}-${arch}.${ext}");
        assert.isNull(config.publish);
        assert.deepStrictEqual(config.nsis, {
          differentialPackage: false,
          deleteAppDataOnUninstall: false,
          include: "apps/desktop/resources/installer.nsh",
        });
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            NodeServices.layer,
            ConfigProvider.layer(
              ConfigProvider.fromEnv({
                env: {
                  GITHUB_REPOSITORY: "tony50228/t3code-zh-tw",
                  T3CODE_DESKTOP_UPDATE_REPOSITORY: "pingdotgg/t3code",
                },
              }),
            ),
          ),
        ),
      ),
  );

  it("targets only T3ZH Studio processes in installer.nsh and never official T3 Code", () => {
    const nshPath = NodePath.resolve(
      import.meta.dirname,
      "../apps/desktop/resources/installer.nsh",
    );
    const content = NodeFS.readFileSync(nshPath, "utf8");
    assert.include(content, "T3ZH Studio");
    assert.notInclude(content, "T3 Code (Alpha)");
    assert.notInclude(content, "T3 Code (Beta)");
    assert.notInclude(content, "T3 Code (Nightly)");
  });
});
