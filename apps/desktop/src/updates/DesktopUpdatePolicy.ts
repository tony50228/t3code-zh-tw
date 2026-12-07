/**
 * DesktopUpdatePolicy - what the administrator's managed policy allows the desktop updater to do.
 * The desktop reads the policy file itself, before any backend runs, and fails closed: a policy it
 * cannot read turns updates off.
 *
 * @module DesktopUpdatePolicy
 */
import {
  managedUpdatesMessage,
  type ManagedPolicyDocument,
  type ManagedUpdatesMode,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as DesktopManagedPolicy from "../app/DesktopManagedPolicy.ts";
import * as DesktopObservability from "../app/DesktopObservability.ts";

export interface UpdatePolicy {
  readonly mode: ManagedUpdatesMode;
  readonly feedUrl: string | undefined;
  readonly allowNightly: boolean;
  /** Why the updater is restricted, shown in place of update actions; `null` when unmanaged. */
  readonly message: string | null;
}

export class DesktopUpdatePolicy extends Context.Service<DesktopUpdatePolicy, UpdatePolicy>()(
  "@t3tools/desktop/updates/DesktopUpdatePolicy",
) {}

export const AUTO_UPDATES_HARD_DISABLED_MESSAGE = "Automatic updates are disabled in T3ZH Studio.";

const disabledT3zhUpdatePolicy: UpdatePolicy = {
  mode: "off",
  feedUrl: undefined,
  allowNightly: false,
  message: AUTO_UPDATES_HARD_DISABLED_MESSAGE,
};

export const unmanagedUpdatePolicy: UpdatePolicy = disabledT3zhUpdatePolicy;

function resolveUpdatePolicy(_document: ManagedPolicyDocument | undefined): UpdatePolicy {
  // Auto-updates and managed feedUrl overrides are hard-disabled in T3ZH Studio.
  return disabledT3zhUpdatePolicy;
}

const { logInfo, logError } = DesktopObservability.makeComponentLogger("desktop-update-policy");

const make = Effect.gen(function* () {
  // Always fail closed with updates off; ignore DesktopManagedPolicy feedUrl overrides.
  yield* logInfo("automatic updates are hard-disabled in T3ZH Studio");
  void DesktopManagedPolicy;
  void managedUpdatesMessage;
  void logError;
  void resolveUpdatePolicy;
  return disabledT3zhUpdatePolicy;
});

export const layer = Layer.effect(DesktopUpdatePolicy, make);

export const layerTest = (policy: UpdatePolicy = unmanagedUpdatePolicy) =>
  Layer.succeed(DesktopUpdatePolicy, policy);
