// @effect-diagnostics nodeBuiltinImport:off -- tests create Windows junctions and verify win32 path normalization directly.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodePathLayer from "@effect/platform-node/NodePath";
import * as HostProcess from "./HostProcess.ts";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as PlatformError from "effect/PlatformError";

import {
  assertSafeT3zhDataPath,
  normalizePathForComparison,
  OfficialDataPathConflictError,
  pathsOverlap,
} from "./officialPathGuard.ts";

describe("officialPathGuard", () => {
  it("normalizes Windows paths case-insensitively and strips trailing separators and extended prefixes", () => {
    const winPath = {
      resolve: NodePath.win32.resolve,
      normalize: NodePath.win32.normalize,
    };
    const left = normalizePathForComparison("\\\\?\\C:\\Users\\Alice\\.T3\\\\", "win32", winPath);
    const right = normalizePathForComparison("c:/users/alice/.t3", "win32", winPath);
    assert.equal(left, right);
    assert.isTrue(pathsOverlap(left, right, "win32"));
  });

  it("detects exact, child, and parent overlaps on Windows", () => {
    assert.isTrue(pathsOverlap("c:\\users\\alice\\.t3", "c:\\users\\alice\\.t3", "win32"));
    assert.isTrue(
      pathsOverlap("c:\\users\\alice\\.t3\\userdata", "c:\\users\\alice\\.t3", "win32"),
    );
    assert.isTrue(pathsOverlap("c:\\users\\alice", "c:\\users\\alice\\.t3", "win32"));
    assert.isFalse(pathsOverlap("c:\\users\\alice\\.t3-zh-tw", "c:\\users\\alice\\.t3", "win32"));
  });

  it.effect("allows dedicated T3ZH Studio paths outside official T3 Code directories", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const platform = yield* HostProcess.Platform;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3zh-guard-safe-" });
      const homeDirectory = NodePath.join(root, "home");
      const appDataDirectory = NodePath.join(homeDirectory, "AppData", "Roaming");
      const baseDir = NodePath.join(homeDirectory, ".t3-zh-tw");
      const stateDir = NodePath.join(baseDir, "userdata");
      const userData = NodePath.join(appDataDirectory, "t3zh-studio");

      const resolvedBase = yield* assertSafeT3zhDataPath({
        label: "baseDir",
        candidatePath: baseDir,
        homeDirectory,
        appDataDirectory,
        platform,
        ambientT3CodeHome: NodePath.join(root, "ambient-official"),
      });
      const resolvedState = yield* assertSafeT3zhDataPath({
        label: "stateDir",
        candidatePath: stateDir,
        homeDirectory,
        appDataDirectory,
        platform,
        ambientT3CodeHome: NodePath.join(root, "ambient-official"),
      });
      const resolvedUserData = yield* assertSafeT3zhDataPath({
        label: "userData",
        candidatePath: userData,
        homeDirectory,
        appDataDirectory,
        platform,
        ambientT3CodeHome: NodePath.join(root, "ambient-official"),
      });

      assert.equal(resolvedBase, NodePath.resolve(baseDir));
      assert.equal(resolvedState, NodePath.resolve(stateDir));
      assert.equal(resolvedUserData, NodePath.resolve(userData));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect.each([
    { name: "official .t3 exact", relativeTo: "home" as const, segment: ".t3" },
    { name: "official .t3 child", relativeTo: "home" as const, segment: ".t3/userdata" },
    { name: "official .t3 parent", relativeTo: "home" as const, segment: "." },
    { name: "official t3code-v2", relativeTo: "appData" as const, segment: "t3code-v2" },
    {
      name: "official T3 Code (Alpha)",
      relativeTo: "appData" as const,
      segment: "T3 Code (Alpha)",
    },
    { name: "official t3code", relativeTo: "appData" as const, segment: "t3code" },
    { name: "ambient T3CODE_HOME", relativeTo: "ambient" as const, segment: "." },
    { name: "ambient T3CODE_HOME child", relativeTo: "ambient" as const, segment: "nested" },
  ])("rejects candidate overlapping $name", ({ relativeTo, segment }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const platform = yield* HostProcess.Platform;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3zh-guard-reject-" });
      const homeDirectory = NodePath.join(root, "home");
      const appDataDirectory = NodePath.join(homeDirectory, "AppData", "Roaming");
      const ambientT3CodeHome = NodePath.join(root, "official-ambient");
      const base =
        relativeTo === "home"
          ? homeDirectory
          : relativeTo === "appData"
            ? appDataDirectory
            : ambientT3CodeHome;
      const candidatePath = NodePath.join(base, segment);

      const exit = yield* assertSafeT3zhDataPath({
        label: "baseDir",
        candidatePath,
        homeDirectory,
        appDataDirectory,
        platform,
        ambientT3CodeHome,
      }).pipe(Effect.exit);

      assert.isTrue(Exit.isFailure(exit));
      const error = Exit.isFailure(exit) ? exit.cause : undefined;
      assert.isDefined(error);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("rejects a junction/symlink pointing to an official directory", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const platform = yield* HostProcess.Platform;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3zh-guard-link-" });
      const homeDirectory = NodePath.join(root, "home");
      const appDataDirectory = NodePath.join(homeDirectory, "AppData", "Roaming");
      const officialDotT3 = NodePath.join(homeDirectory, ".t3");
      const linkPath = NodePath.join(root, "innocent-link");

      yield* fs.makeDirectory(officialDotT3, { recursive: true });
      yield* Effect.promise(() =>
        NodeFSP.symlink(officialDotT3, linkPath, platform === "win32" ? "junction" : "dir"),
      );

      // Direct link and non-existent child under the link must both be rejected.
      for (const candidate of [linkPath, NodePath.join(linkPath, "userdata")]) {
        const result = yield* assertSafeT3zhDataPath({
          label: "baseDir",
          candidatePath: candidate,
          homeDirectory,
          appDataDirectory,
          platform,
        }).pipe(Effect.flip);

        assert.instanceOf(result, OfficialDataPathConflictError);
        assert.equal(result.reason, "overlap");
      }
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("rejects unverifiable paths when realPath fails with non-ENOENT", () =>
    Effect.gen(function* () {
      const failingFs = FileSystem.makeNoop({
        realPath: (target) =>
          Effect.fail(
            PlatformError.systemError({
              _tag: "PermissionDenied",
              module: "FileSystem",
              method: "realPath",
              pathOrDescriptor: target,
            }),
          ),
      });

      const result = yield* assertSafeT3zhDataPath({
        label: "baseDir",
        candidatePath: "/tmp/t3zh-unreadable",
        homeDirectory: "/home/alice",
        appDataDirectory: "/home/alice/.config",
        platform: "linux",
      }).pipe(
        Effect.flip,
        Effect.provide(
          Layer.mergeAll(Layer.succeed(FileSystem.FileSystem, failingFs), NodePathLayer.layerPosix),
        ),
      );

      assert.instanceOf(result, OfficialDataPathConflictError);
      assert.equal(result.reason, "unverifiable");
    }),
  );
});
