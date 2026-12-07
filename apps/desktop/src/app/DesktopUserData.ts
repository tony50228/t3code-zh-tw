import {
  assertSafeT3zhDataPath,
  type OfficialDataPathConflictError,
} from "@t3tools/shared/officialPathGuard";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";

export class DesktopUserDataInitializationError extends Schema.TaggedError<DesktopUserDataInitializationError>()(
  "DesktopUserDataInitializationError",
  {
    operation: Schema.Literals(["inspect", "read", "create-directory", "write"]),
    resourcePath: Schema.String,
    category: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message() {
    return `Could not initialize Electron user data during ${this.operation} at ${this.resourcePath} (${this.category}).`;
  }

  static fromFileSystem(
    cause: PlatformError.PlatformError,
    operation: DesktopUserDataInitializationError["operation"],
    resourcePath: string,
  ) {
    return new DesktopUserDataInitializationError({
      operation,
      resourcePath,
      category: cause.reason._tag,
      cause,
    });
  }
}

export const resolveUserDataPath = Effect.fn("desktop.userData.resolveUserDataPath")(
  function* (input: {
    readonly appDataDirectory: string;
    readonly isDevelopment: boolean;
    readonly platform: NodeJS.Platform;
    readonly homeDirectory?: string;
    readonly ambientOfficialT3Home?: Option.Option<string>;
  }): Effect.fn.Return<string, OfficialDataPathConflictError, FileSystem.FileSystem | Path.Path> {
    const path = yield* Path.Path;
    const folderName = input.isDevelopment ? "t3zh-studio-dev" : "t3zh-studio";
    const destinationPath = path.join(input.appDataDirectory, folderName);
    const homeDirectory = input.homeDirectory ?? path.dirname(input.appDataDirectory);
    const ambientT3CodeHome =
      input.ambientOfficialT3Home !== undefined
        ? Option.getOrUndefined(input.ambientOfficialT3Home)
        : undefined;
    // T3ZH Studio never copies Local State or imports profiles from official T3 Code directories.
    return yield* assertSafeT3zhDataPath({
      label: "userData",
      candidatePath: destinationPath,
      homeDirectory,
      appDataDirectory: input.appDataDirectory,
      platform: input.platform,
      ambientT3CodeHome,
    });
  },
);

export const validateDesktopDataPaths = Effect.fn("desktop.userData.validateDesktopDataPaths")(
  function* (input: {
    readonly appDataDirectory: string;
    readonly baseDir: string;
    readonly stateDir: string;
    readonly isDevelopment: boolean;
    readonly platform: NodeJS.Platform;
    readonly homeDirectory: string;
    readonly ambientOfficialT3Home: Option.Option<string>;
  }): Effect.fn.Return<string, OfficialDataPathConflictError, FileSystem.FileSystem | Path.Path> {
    const ambientT3CodeHome = Option.getOrUndefined(input.ambientOfficialT3Home);
    const userDataPath = yield* resolveUserDataPath(input);
    yield* assertSafeT3zhDataPath({
      label: "baseDir",
      candidatePath: input.baseDir,
      homeDirectory: input.homeDirectory,
      appDataDirectory: input.appDataDirectory,
      platform: input.platform,
      ambientT3CodeHome,
    });
    yield* assertSafeT3zhDataPath({
      label: "stateDir",
      candidatePath: input.stateDir,
      homeDirectory: input.homeDirectory,
      appDataDirectory: input.appDataDirectory,
      platform: input.platform,
      ambientT3CodeHome,
    });
    return userDataPath;
  },
);

const GPU_CACHE_DIRECTORIES = [
  "GPUCache",
  "GrShaderCache",
  "ShaderCache",
  "DawnGraphiteCache",
  "DawnWebGPUCache",
  "GPUPersistentCache",
];

// Keyed on Electron, not Chromium: Electron patches ship Chromium backports under the same Chrome version.
export const clearStaleGpuCaches = Effect.fn("desktop.userData.clearStaleGpuCaches")(
  function* (input: { readonly userDataPath: string; readonly electronVersion: string }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const markerPath = path.join(input.userDataPath, "gpu-cache-electron-version");
    const cachedVersion = yield* fs.readFileString(markerPath).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.undefined,
      ),
    );
    if (cachedVersion?.trim() === input.electronVersion) return;
    for (const name of GPU_CACHE_DIRECTORIES) {
      yield* fs.remove(path.join(input.userDataPath, name), { recursive: true, force: true });
    }
    yield* fs.makeDirectory(input.userDataPath, { recursive: true });
    yield* fs.writeFileString(markerPath, input.electronVersion);
  },
  (effect, input) =>
    effect.pipe(
      Effect.catch((error) =>
        Effect.logWarning("could not clear stale GPU caches", {
          userDataPath: input.userDataPath,
          electronVersion: input.electronVersion,
          error: error.message,
        }),
      ),
    ),
);
