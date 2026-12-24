/**
 * Reads the theme chosen in the official T3 Code desktop app, which it keeps in its own browser
 * profile where only the desktop shell can reach it.
 *
 * @author Braydon (Rainnny)
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { readChromiumLocalStorage } from "../../app/chromiumLocalStorage.ts";
import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as IpcChannels from "../channels.ts";
import { makeIpcMethod } from "../DesktopIpc.ts";

// The current profile first, then the ones older versions used.
const OFFICIAL_PROFILE_NAMES = ["t3code-v2", "T3 Code (Alpha)", "t3code"];
const OFFICIAL_ORIGIN = "t3code://app";
const THEME_KEYS = new Set([
  "t3code:theme",
  "t3code:themes:v1",
  "t3code:theme-follow-system",
  "t3code:theme-appearance-mode",
  "t3code:theme-halves:v1",
]);

const readTheme = Effect.gen(function* () {
  const { appDataDirectory } = yield* DesktopEnvironment.DesktopEnvironment;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  for (const name of OFFICIAL_PROFILE_NAMES) {
    const directory = path.join(appDataDirectory, name, "Local Storage", "leveldb");
    if (!(yield* fs.exists(directory))) continue;
    const items = yield* readChromiumLocalStorage(directory, OFFICIAL_ORIGIN);
    return Object.fromEntries([...items].filter(([key]) => THEME_KEYS.has(key)));
  }
  return {};
});

export const getOfficialTheme = makeIpcMethod({
  channel: IpcChannels.GET_OFFICIAL_THEME_CHANNEL,
  payload: Schema.Void,
  result: Schema.Record(Schema.String, Schema.String),
  handler: Effect.fn("desktop.ipc.officialTheme.get")(function* () {
    return yield* readTheme.pipe(
      Effect.tapError((error) =>
        Effect.logWarning("Could not read the official app's theme", { error }),
      ),
      Effect.orElseSucceed((): Record<string, string> => ({})),
    );
  }),
});
