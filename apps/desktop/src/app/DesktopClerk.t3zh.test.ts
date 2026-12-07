// @effect-diagnostics nodeBuiltinImport:off - Verifies no clerk directory or official files are touched on disk.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { vi } from "vite-plus/test";
import { codexAuthHandoffUrl, readCodexAuthHandoff } from "@t3tools/shared/codexAuthHandoff";
import { promptLinkAppPath, promptLinkDeepLink } from "@t3tools/shared/promptLinks";
import { providerAuthReturnUrl } from "@t3tools/shared/providerAuthReturnUrl";
import { buildPairingAppLink, readPairingAppLink } from "@t3tools/shared/remote";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

const { createClerkBridgeMock, clerkStorageMock } = vi.hoisted(() => ({
  createClerkBridgeMock: vi.fn((_options: { renderer: { scheme: string; host: string } }) => ({
    cleanup: vi.fn(),
  })),
  clerkStorageMock: vi.fn((options: { path: string }) => options),
}));

vi.mock("@clerk/electron", () => ({
  createClerkBridge: createClerkBridgeMock,
}));

vi.mock("@clerk/electron/storage", () => ({
  storage: clerkStorageMock,
}));

import * as ElectronApp from "../electron/ElectronApp.ts";
import * as ElectronProtocol from "../electron/ElectronProtocol.ts";
import * as ElectronShell from "../electron/ElectronShell.ts";
import * as DesktopClerk from "./DesktopClerk.ts";
import * as DesktopEnvironment from "./DesktopEnvironment.ts";

const makeTestEnv = (overrides: {
  readonly homeDirectory: string;
  readonly appDataDirectory: string;
  readonly baseDir: string;
  readonly stateDir: string;
  readonly isDevelopment?: boolean;
  readonly platform?: NodeJS.Platform;
  readonly ambientOfficialT3Home?: Option.Option<string>;
}) =>
  DesktopEnvironment.DesktopEnvironment.of({
    homeDirectory: overrides.homeDirectory,
    appDataDirectory: overrides.appDataDirectory,
    baseDir: overrides.baseDir,
    stateDir: overrides.stateDir,
    isDevelopment: overrides.isDevelopment ?? false,
    platform: overrides.platform ?? "win32",
    ambientOfficialT3Home: overrides.ambientOfficialT3Home ?? Option.none(),
  } as unknown as DesktopEnvironment.DesktopEnvironment["Service"]);

const makeElectronAppStub = (calls: {
  readonly setPath: Array<readonly [string, string]>;
  readonly setAsDefaultProtocolClient: Array<string>;
}) =>
  Layer.succeed(ElectronApp.ElectronApp, {
    metadata: Effect.die("unexpected metadata"),
    name: Effect.succeed("T3ZH Studio"),
    systemLocale: Effect.succeed("zh-TW"),
    preferredSystemLanguages: Effect.succeed(["zh-TW"]),
    whenReady: Effect.void,
    requestSingleInstanceLock: Effect.succeed(true),
    quit: Effect.void,
    exit: () => Effect.void,
    relaunch: () => Effect.void,
    setPath: (name, value) =>
      Effect.sync(() => {
        calls.setPath.push([name, value]);
      }),
    setName: () => Effect.void,
    setAboutPanelOptions: () => Effect.void,
    setAppUserModelId: () => Effect.void,
    getAppMetrics: Effect.succeed([]),
    setAsDefaultProtocolClient: (protocol) =>
      Effect.sync(() => {
        calls.setAsDefaultProtocolClient.push(protocol);
        return true;
      }),
    setDesktopName: () => Effect.void,
    setDockIcon: () => Effect.void,
    appendCommandLineSwitch: () => Effect.void,
    onBeforeQuitForUpdate: () => Effect.void,
    removeCommandLineSwitch: () => Effect.void,
    on: () => Effect.void,
  } satisfies ElectronApp.ElectronApp["Service"]);

const electronShellStub = Layer.succeed(ElectronShell.ElectronShell, {
  openExternal: () => Effect.succeed(true),
  openSystemSettings: () => Effect.succeed(true),
  copyText: () => Effect.void,
} satisfies ElectronShell.ElectronShell["Service"]);

describe("DesktopClerk & Protocol T3ZH Studio security isolation (F-01, F-02)", () => {
  it("uses t3zh and t3zh-dev schemes across protocol and shared link helpers, never t3code", () => {
    assert.equal(ElectronProtocol.getDesktopScheme(false), "t3zh");
    assert.equal(ElectronProtocol.getDesktopScheme(true), "t3zh-dev");
    assert.equal(ElectronProtocol.getDesktopOrigin(false), "t3zh://app");
    assert.equal(ElectronProtocol.getDesktopOrigin(true), "t3zh-dev://app");

    const pairLink = buildPairingAppLink("https://host.example.com/#token=abc");
    assert.isTrue(pairLink.startsWith("t3zh://pair?"));
    assert.equal(readPairingAppLink(pairLink), "https://host.example.com/#token=abc");
    assert.isNull(readPairingAppLink("t3code://pair?pairingUrl=https%3A%2F%2Fhost.example.com"));

    assert.equal(promptLinkDeepLink("/new?prompt=hi"), "t3zh://new?prompt=hi");
    assert.equal(promptLinkAppPath("t3zh://new?prompt=hi"), "/new?prompt=hi");
    assert.equal(promptLinkAppPath("t3zh-dev://threads/e1/t1"), "/e1/t1");
    assert.isNull(promptLinkAppPath("t3code://new?prompt=hi"));

    assert.equal(providerAuthReturnUrl("t3zh://app/welcome"), "t3zh://app/welcome");
    assert.equal(providerAuthReturnUrl("t3zh-dev://app/settings"), "t3zh-dev://app/settings");
    assert.isUndefined(providerAuthReturnUrl("t3code://app/welcome"));

    const handoffUrl = codexAuthHandoffUrl(
      {
        authorizationUrl:
          "https://auth.openai.com/api/accounts/authorize?redirect_uri=http%3A%2F%2F127.0.0.1%3A4567%2Fauth%2Fcallback&state=abcdefghijklmnop&response_type=code&code_challenge_method=S256&code_challenge=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&client_id=dynamic_agent_client",
        returnUrl: "t3zh://app/settings/providers",
        environmentId: "env-1" as never,
        instanceId: "inst-1" as never,
        flowId: "flow-1",
      },
      false,
    );
    assert.isTrue(handoffUrl.startsWith("t3zh://auth/codex?"));
    assert.isDefined(readCodexAuthHandoff(handoffUrl, false));
    assert.isUndefined(readCodexAuthHandoff(handoffUrl.replace("t3zh://", "t3code://"), false));
  });

  it.effect("registers t3zh / t3zh-dev in createClerkBridge and never t3code", () =>
    Effect.gen(function* () {
      createClerkBridgeMock.mockClear();
      clerkStorageMock.mockClear();
      const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3zh-clerk-scheme-"));
      try {
        const home = NodePath.join(root, "home");
        const appData = NodePath.join(root, "appdata");
        const baseDir = NodePath.join(home, ".t3-zh-tw");
        NodeFS.mkdirSync(home, { recursive: true });
        NodeFS.mkdirSync(appData, { recursive: true });

        for (const isDevelopment of [false, true]) {
          createClerkBridgeMock.mockClear();
          const calls = {
            setPath: [] as Array<readonly [string, string]>,
            setAsDefaultProtocolClient: [] as Array<string>,
          };
          yield* Effect.scoped(
            DesktopClerk.make.pipe(
              Effect.provide(
                Layer.mergeAll(
                  NodeServices.layer,
                  makeElectronAppStub(calls),
                  electronShellStub,
                  Layer.succeed(
                    DesktopEnvironment.DesktopEnvironment,
                    makeTestEnv({
                      homeDirectory: home,
                      appDataDirectory: appData,
                      baseDir,
                      stateDir: NodePath.join(baseDir, isDevelopment ? "dev" : "userdata"),
                      isDevelopment,
                    }),
                  ),
                ),
              ),
            ),
          );

          assert.equal(createClerkBridgeMock.mock.calls.length, 1);
          const options = createClerkBridgeMock.mock.calls[0]![0];
          assert.equal(options.renderer.scheme, isDevelopment ? "t3zh-dev" : "t3zh");
          assert.notEqual(options.renderer.scheme, "t3code");
          assert.notEqual(options.renderer.scheme, "t3code-dev");
        }
      } finally {
        NodeFS.rmSync(root, { recursive: true, force: true });
      }
    }),
  );

  it.effect(
    "F-02: fails closed before setPath, GPU cache writes, or Clerk store init when T3ZH_HOME points to official .t3",
    () =>
      Effect.gen(function* () {
        createClerkBridgeMock.mockClear();
        clerkStorageMock.mockClear();
        const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3zh-clerk-f02-"));
        try {
          const home = NodePath.join(root, "home");
          const appData = NodePath.join(root, "appdata");
          const officialDotT3 = NodePath.join(home, ".t3");
          const officialStateDir = NodePath.join(officialDotT3, "userdata");
          const sentinelPath = NodePath.join(officialStateDir, "sentinel.txt");
          NodeFS.mkdirSync(officialStateDir, { recursive: true });
          NodeFS.mkdirSync(appData, { recursive: true });
          NodeFS.writeFileSync(sentinelPath, "official-untouched", "utf8");

          const calls = {
            setPath: [] as Array<readonly [string, string]>,
            setAsDefaultProtocolClient: [] as Array<string>,
          };

          const error = yield* Effect.scoped(
            DesktopClerk.make.pipe(
              Effect.provide(
                Layer.mergeAll(
                  NodeServices.layer,
                  makeElectronAppStub(calls),
                  electronShellStub,
                  Layer.succeed(
                    DesktopEnvironment.DesktopEnvironment,
                    makeTestEnv({
                      homeDirectory: home,
                      appDataDirectory: appData,
                      baseDir: officialDotT3,
                      stateDir: officialStateDir,
                    }),
                  ),
                ),
              ),
            ),
          ).pipe(Effect.flip);

          assert.equal(error._tag, "OfficialDataPathConflictError");
          assert.equal(calls.setPath.length, 0);
          assert.equal(createClerkBridgeMock.mock.calls.length, 0);
          assert.equal(clerkStorageMock.mock.calls.length, 0);
          assert.isFalse(NodeFS.existsSync(NodePath.join(officialStateDir, "clerk")));
          assert.isFalse(
            NodeFS.existsSync(NodePath.join(appData, "t3zh-studio", "gpu-cache-electron-version")),
          );
          assert.equal(NodeFS.readFileSync(sentinelPath, "utf8"), "official-untouched");
        } finally {
          NodeFS.rmSync(root, { recursive: true, force: true });
        }
      }),
  );
});
