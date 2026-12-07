import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

/**
 * T3ZH Studio intentionally disables V1 Local Storage import so official
 * T3 Code (`T3 Code (Alpha)` / `t3code`) profiles are never read or migrated.
 */
export class DesktopLegacyLocalStorage extends Context.Service<
  DesktopLegacyLocalStorage,
  {
    readonly load: (userDataPath: string) => Effect.Effect<void>;
    readonly take: Effect.Effect<Option.Option<Readonly<Record<string, string>>>>;
    readonly complete: Effect.Effect<void>;
  }
>()("@t3tools/desktop/app/DesktopLegacyLocalStorage") {}

const make = Effect.succeed(
  DesktopLegacyLocalStorage.of({
    load: Effect.fn("DesktopLegacyLocalStorage.load")(function* (_userDataPath: string) {
      yield* Effect.void;
    }),
    take: Effect.succeedNone,
    complete: Effect.void,
  }),
);

export const layer = Layer.effect(DesktopLegacyLocalStorage, make);
