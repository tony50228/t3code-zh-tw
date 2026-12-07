import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";

export type T3zhDataPathLabel = "baseDir" | "stateDir" | "userData";

export class OfficialDataPathConflictError extends Schema.TaggedError<OfficialDataPathConflictError>()(
  "OfficialDataPathConflictError",
  {
    label: Schema.Literals(["baseDir", "stateDir", "userData"]),
    candidatePath: Schema.String,
    reason: Schema.Literals(["overlap", "unverifiable"]),
    conflictingPath: Schema.optionalKey(Schema.String),
    detail: Schema.optionalKey(Schema.String),
  },
) {
  override get message(): string {
    if (this.reason === "overlap") {
      return (
        `T3ZH Studio refused to use ${this.label} "${this.candidatePath}" because it overlaps ` +
        `the official T3 Code data path "${this.conflictingPath ?? "unknown"}". ` +
        `Set T3ZH_HOME to a dedicated directory outside official T3 Code paths.`
      );
    }
    return (
      `T3ZH Studio refused to use ${this.label} "${this.candidatePath}" because its path could not be verified ` +
      `against official T3 Code data directories${this.detail ? ` (${this.detail})` : ""}. ` +
      `Set T3ZH_HOME to a valid, accessible directory.`
    );
  }
}

export class EnvVarCaseConflictError extends Schema.TaggedError<EnvVarCaseConflictError>()(
  "EnvVarCaseConflictError",
  {
    envVarName: Schema.String,
    conflictingKeys: Schema.Array(Schema.String),
  },
) {
  override get message(): string {
    return (
      `T3ZH Studio refused to start because conflicting case variants of ${this.envVarName} are set ` +
      `(${this.conflictingKeys.join(", ")}). Remove the duplicate variable or set them to the same value.`
    );
  }
}

export function findPlatformEnvVarKeys(
  env: Readonly<Record<string, string | undefined>>,
  names: ReadonlyArray<string>,
  platform: NodeJS.Platform,
): ReadonlyArray<string> {
  if (platform !== "win32") {
    return names.filter((name) => Object.prototype.hasOwnProperty.call(env, name));
  }
  const lowered = new Set(names.map((name) => name.toLowerCase()));
  return Object.keys(env).filter((key) => lowered.has(key.toLowerCase()));
}

export function stripPlatformEnvVars(
  env: Readonly<Record<string, string | undefined>>,
  names: ReadonlyArray<string>,
  platform: NodeJS.Platform,
): Record<string, string | undefined> {
  const lowered =
    platform === "win32" ? new Set(names.map((name) => name.toLowerCase())) : new Set(names);
  const result: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(env)) {
    const compareKey = platform === "win32" ? key.toLowerCase() : key;
    if (lowered.has(compareKey)) continue;
    result[key] = value;
  }
  return result;
}

export function readPlatformEnvVarSync(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  platform: NodeJS.Platform,
):
  | { readonly ok: true; readonly value: string | undefined }
  | { readonly ok: false; readonly error: EnvVarCaseConflictError } {
  if (platform !== "win32") {
    const raw = env[name];
    const trimmed = raw?.trim();
    return { ok: true, value: trimmed && trimmed.length > 0 ? trimmed : undefined };
  }

  const target = name.toLowerCase();
  const matches: Array<readonly [string, string]> = [];
  for (const [key, value] of Object.entries(env)) {
    if (key.toLowerCase() !== target || value === undefined) continue;
    matches.push([key, value.trim()]);
  }

  if (matches.length === 0) {
    return { ok: true, value: undefined };
  }

  const distinctValues = new Set(matches.map(([, value]) => value));
  if (distinctValues.size > 1) {
    return {
      ok: false,
      error: new EnvVarCaseConflictError({
        envVarName: name,
        conflictingKeys: matches.map(([key]) => key),
      }),
    };
  }

  const resolved = matches[0]![1];
  return { ok: true, value: resolved.length > 0 ? resolved : undefined };
}

export const readPlatformEnvVar = (
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  platform: NodeJS.Platform,
): Effect.Effect<string | undefined, EnvVarCaseConflictError> =>
  Effect.suspend(() => {
    const result = readPlatformEnvVarSync(env, name, platform);
    return result.ok ? Effect.succeed(result.value) : Effect.fail(result.error);
  });

export interface OfficialProtectedPath {
  readonly label: string;
  readonly path: string;
}

const stripWindowsExtendedPrefix = (value: string): string => {
  if (value.startsWith("\\\\?\\UNC\\") || value.startsWith("\\\\?\\unc\\")) {
    return `\\\\${value.slice(8)}`;
  }
  if (value.startsWith("\\\\?\\")) {
    return value.slice(4);
  }
  return value;
};

const expandHomePrefix = (
  rawPath: string,
  homeDirectory: string,
  joinPath: (first: string, ...segments: string[]) => string,
): string => {
  if (rawPath === "~") return homeDirectory;
  if (rawPath.startsWith("~/") || rawPath.startsWith("~\\")) {
    return joinPath(homeDirectory, rawPath.slice(2));
  }
  return rawPath;
};

const isWindowsRoot = (normalized: string): boolean =>
  /^[a-z]:\\$/i.test(normalized) || /^\\\\[^\\]+\\[^\\]+\\?$/.test(normalized);

export function normalizePathForComparison(
  rawPath: string,
  platform: NodeJS.Platform,
  pathApi: Pick<Path.Path, "resolve" | "normalize">,
): string {
  const cleaned = platform === "win32" ? stripWindowsExtendedPrefix(rawPath) : rawPath;
  let normalized = pathApi.normalize(pathApi.resolve(cleaned));
  if (platform === "win32") {
    normalized = normalized.replaceAll("/", "\\");
    while (normalized.length > 1 && normalized.endsWith("\\") && !isWindowsRoot(normalized)) {
      normalized = normalized.slice(0, -1);
    }
    return normalized.toLowerCase();
  }
  while (normalized.length > 1 && normalized.endsWith("/")) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

export function pathsOverlap(
  leftNormalized: string,
  rightNormalized: string,
  platform: NodeJS.Platform,
): boolean {
  if (leftNormalized === rightNormalized) {
    return true;
  }
  const sep = platform === "win32" ? "\\" : "/";
  const leftPrefix = leftNormalized.endsWith(sep) ? leftNormalized : `${leftNormalized}${sep}`;
  const rightPrefix = rightNormalized.endsWith(sep) ? rightNormalized : `${rightNormalized}${sep}`;
  return rightNormalized.startsWith(leftPrefix) || leftNormalized.startsWith(rightPrefix);
}

function resolveOfficialProtectedPaths(input: {
  readonly homeDirectory: string;
  readonly appDataDirectory: string;
  readonly ambientT3CodeHome?: string | undefined;
  readonly pathApi: Pick<Path.Path, "join" | "resolve">;
}): ReadonlyArray<OfficialProtectedPath> {
  const { homeDirectory, appDataDirectory, ambientT3CodeHome, pathApi } = input;
  const protectedPaths: Array<OfficialProtectedPath> = [
    { label: "official .t3", path: pathApi.join(homeDirectory, ".t3") },
    { label: "official t3code-v2", path: pathApi.join(appDataDirectory, "t3code-v2") },
    { label: "official T3 Code (Alpha)", path: pathApi.join(appDataDirectory, "T3 Code (Alpha)") },
    { label: "official t3code", path: pathApi.join(appDataDirectory, "t3code") },
  ];

  const trimmedAmbient = ambientT3CodeHome?.trim();
  if (trimmedAmbient && trimmedAmbient.length > 0) {
    protectedPaths.push({
      label: "ambient T3CODE_HOME",
      path: pathApi.resolve(expandHomePrefix(trimmedAmbient, homeDirectory, pathApi.join)),
    });
  }

  return protectedPaths;
}

const isNotFoundOrNotDir = (error: PlatformError.PlatformError): boolean => {
  if (error.reason._tag === "NotFound") return true;
  const code =
    error.cause instanceof Error && "code" in error.cause
      ? String((error.cause as { code?: unknown }).code)
      : "";
  return code === "ENOENT" || code === "ENOTDIR";
};

const resolveDeepestRealPath = Effect.fn("officialPathGuard.resolveDeepestRealPath")(function* (
  absolutePath: string,
): Effect.fn.Return<string, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const pathApi = yield* Path.Path;
  const tailSegments: Array<string> = [];
  let current = absolutePath;

  while (true) {
    const realPathResult = yield* fs.realPath(current).pipe(
      Effect.map((resolved) => ({ ok: true as const, resolved })),
      Effect.catch((error) => Effect.succeed({ ok: false as const, error })),
    );

    if (realPathResult.ok) {
      return tailSegments.length === 0
        ? realPathResult.resolved
        : pathApi.join(realPathResult.resolved, ...[...tailSegments].reverse());
    }

    if (!isNotFoundOrNotDir(realPathResult.error)) {
      return yield* realPathResult.error;
    }

    // If realPath reported NotFound but readLink succeeds, this is a dangling symlink/junction.
    const isDanglingLink = yield* fs.readLink(current).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );
    if (isDanglingLink) {
      return yield* realPathResult.error;
    }

    const parent = pathApi.dirname(current);
    if (parent === current) {
      return absolutePath;
    }
    tailSegments.push(pathApi.basename(current));
    current = parent;
  }
});

export interface AssertSafeT3zhDataPathInput {
  readonly label: T3zhDataPathLabel;
  readonly candidatePath: string;
  readonly homeDirectory: string;
  readonly appDataDirectory: string;
  readonly platform: NodeJS.Platform;
  readonly ambientT3CodeHome?: string | undefined;
}

export const assertSafeT3zhDataPath = Effect.fn("officialPathGuard.assertSafeT3zhDataPath")(
  function* (input: AssertSafeT3zhDataPathInput) {
    const pathApi = yield* Path.Path;
    const trimmedCandidate = input.candidatePath.trim();
    if (trimmedCandidate.length === 0) {
      return yield* new OfficialDataPathConflictError({
        label: input.label,
        candidatePath: input.candidatePath,
        reason: "unverifiable",
        detail: "path is empty",
      });
    }

    const expandedCandidate = expandHomePrefix(trimmedCandidate, input.homeDirectory, pathApi.join);
    const absoluteCandidate = pathApi.resolve(expandedCandidate);
    const lexicalCandidate = normalizePathForComparison(absoluteCandidate, input.platform, pathApi);

    const realCandidateRaw = yield* resolveDeepestRealPath(absoluteCandidate).pipe(
      Effect.mapError(
        (error) =>
          new OfficialDataPathConflictError({
            label: input.label,
            candidatePath: absoluteCandidate,
            reason: "unverifiable",
            detail: error.message,
          }),
      ),
    );
    const realCandidate = normalizePathForComparison(realCandidateRaw, input.platform, pathApi);

    const protectedPaths = resolveOfficialProtectedPaths({
      homeDirectory: input.homeDirectory,
      appDataDirectory: input.appDataDirectory,
      ambientT3CodeHome: input.ambientT3CodeHome,
      pathApi,
    });

    for (const target of protectedPaths) {
      const lexicalTarget = normalizePathForComparison(target.path, input.platform, pathApi);
      const realTargetRaw = yield* resolveDeepestRealPath(target.path).pipe(
        Effect.orElseSucceed(() => target.path),
      );
      const realTarget = normalizePathForComparison(realTargetRaw, input.platform, pathApi);

      if (
        pathsOverlap(lexicalCandidate, lexicalTarget, input.platform) ||
        pathsOverlap(realCandidate, lexicalTarget, input.platform) ||
        pathsOverlap(lexicalCandidate, realTarget, input.platform) ||
        pathsOverlap(realCandidate, realTarget, input.platform)
      ) {
        return yield* new OfficialDataPathConflictError({
          label: input.label,
          candidatePath: absoluteCandidate,
          reason: "overlap",
          conflictingPath: target.path,
        });
      }
    }

    return absoluteCandidate;
  },
);

export function resolveDefaultAppDataDirectory(input: {
  readonly homeDirectory: string;
  readonly platform: NodeJS.Platform;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly joinPath: (first: string, ...segments: string[]) => string;
}): string {
  if (input.platform === "win32") {
    const appDataResult = readPlatformEnvVarSync(input.env, "APPDATA", "win32");
    const appData = appDataResult.ok ? appDataResult.value : input.env.APPDATA?.trim();
    return appData && appData.length > 0
      ? appData
      : input.joinPath(input.homeDirectory, "AppData", "Roaming");
  }
  if (input.platform === "darwin") {
    return input.joinPath(input.homeDirectory, "Library", "Application Support");
  }
  const xdgConfigHome = input.env.XDG_CONFIG_HOME?.trim();
  return xdgConfigHome && xdgConfigHome.length > 0
    ? xdgConfigHome
    : input.joinPath(input.homeDirectory, ".config");
}
