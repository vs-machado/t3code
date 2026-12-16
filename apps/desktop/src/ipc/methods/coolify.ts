import * as Electron from "electron";
import { CoolifyRequest, CoolifyResult } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as Schema from "effect/Schema";
import { ElectronSafeStorage } from "../../electron/ElectronSafeStorage.ts";
import { COOLIFY_CHANNEL } from "../channels.ts";
import { makeIpcMethod } from "../DesktopIpc.ts";
import { checkCoolify, instanceOrigin, unavailable } from "./coolifyApi.ts";

const connectionSchema = Schema.fromJsonString(
  Schema.Struct({
    kind: Schema.Literal("kanban-coolify-v1"),
    origin: Schema.String,
    token: Schema.String,
  }),
);
const readConnection = Schema.decodeSync(connectionSchema);
const writeConnection = Schema.encodeSync(connectionSchema);
const failed = () => "Coolify unavailable" as const;
function reader(origin: string, token: string) {
  return async (path: string) => {
    const response = await Electron.net.fetch(origin + "/api/v1/" + path, {
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error("Coolify unavailable");
    return response.json();
  };
}
export const coolify = makeIpcMethod({
  channel: COOLIFY_CHANNEL,
  payload: CoolifyRequest,
  result: CoolifyResult,
  handler: Effect.fn("desktop.coolify")(
    function* (input: typeof CoolifyRequest.Type) {
      const storage = yield* ElectronSafeStorage;
      if (
        !(yield* storage.isEncryptionAvailable) ||
        Option.getOrNull(yield* storage.selectedStorageBackend) === "basic_text"
      )
        return unavailable;
      if (input.type === "connect") {
        const origin = yield* Effect.try({
          try: () => instanceOrigin(input.url, input.allowHttp),
          catch: failed,
        });
        const token = input.token.trim();
        if (!token || /[\r\n]/.test(token)) return unavailable;
        const verified = yield* Effect.tryPromise({
          try: () => checkCoolify(origin, reader(origin, token)),
          catch: failed,
        });
        const sealed = yield* storage.encryptString(
          writeConnection({ kind: "kanban-coolify-v1", origin, token }),
        );
        return { ...verified, connection: btoa(String.fromCharCode(...sealed)) };
      }
      const bytes = yield* Effect.try({
        try: () => Uint8Array.from(atob(input.connection), (c) => c.charCodeAt(0)),
        catch: failed,
      });
      const raw = yield* storage.decryptString(bytes);
      const saved = yield* Effect.try({ try: () => readConnection(raw), catch: failed });
      return yield* Effect.tryPromise({
        try: () =>
          checkCoolify(
            instanceOrigin(saved.origin, true),
            reader(saved.origin, saved.token),
            input,
          ),
        catch: failed,
      });
    },
    Effect.orElseSucceed(() => unavailable),
  ),
});
