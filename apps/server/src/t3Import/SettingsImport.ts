/**
 * Adds the official app's settings, keys, shortcuts and themes to this one's while it runs.
 * Whatever is already set here stays; the settings and shortcuts files are watched for changes.
 *
 * @author Braydon (Rainnny)
 */
import { KeybindingRule, MAX_KEYBINDINGS_COUNT } from "@t3tools/contracts/keybindings";
import { ServerSettings } from "@t3tools/contracts/settings";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import {
  CLIENT_SETTINGS_FILE_NAME,
  decodeClientSettingsJson,
} from "@t3tools/shared/clientSettingsFile";
import { DEFAULT_KEYBINDINGS } from "@t3tools/shared/keybindings";
import { fromJsonStringPretty, fromLenientJson } from "@t3tools/shared/schemaJson";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import type { OfficialInstall } from "./OfficialInstall.ts";

type JsonObject = Readonly<Record<string, unknown>>;

const decodeObject = Schema.decodeUnknownEffect(
  fromLenientJson(Schema.Record(Schema.String, Schema.Unknown)),
);
const decodeList = Schema.decodeUnknownEffect(fromLenientJson(Schema.Array(Schema.Unknown)));
const encodeJson = Schema.encodeEffect(fromJsonStringPretty(Schema.Unknown));
const decodeSettingsExit = Schema.decodeUnknownExit(ServerSettings);
const decodeRuleExit = Schema.decodeUnknownExit(KeybindingRule);

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Each app keeps its worktrees in its own folder.
const OWN_FOLDER_KEYS = new Set(["worktreesDirectory", "previousWorktreesDirectories"]);

const PROJECT_KEYS = new Set([
  "projectSettingsOverrides",
  "projectAgentBrowserAccessOverrides",
  "projectAutoPullOverrides",
  "projectScriptOverrides",
]);

// Settings that list separate things, so one added here does not hide the official app's others.
const LIST_KEYS = new Set([
  ...PROJECT_KEYS,
  "providerInstances",
  "providerModelPreferences",
  "mcpServers",
  "sourceControlHosts",
  "usageLimitSources",
  "textGenerators",
]);

const isReadable = (key: string, value: unknown) =>
  Exit.isSuccess(decodeSettingsExit({ [key]: value }));

/** `movedProjects` maps each moved project's official id to its id here. */
const mergeSettings = (
  official: JsonObject,
  mine: JsonObject,
  options: { readonly general: boolean; readonly movedProjects: ReadonlyMap<string, string> },
): JsonObject => {
  const merged: Record<string, unknown> = { ...mine };
  for (const [key, officialValue] of Object.entries(official)) {
    const perProject = PROJECT_KEYS.has(key);
    if (OWN_FOLDER_KEYS.has(key) || (!options.general && !perProject)) continue;
    let value = officialValue;
    if (perProject && isObject(value)) {
      value = Object.fromEntries(
        Object.entries(value).flatMap(([projectId, setting]) => {
          const movedTo = options.movedProjects.get(projectId);
          return movedTo === undefined ? [] : [[movedTo, setting]];
        }),
      );
    }
    const current = mine[key];
    if (LIST_KEYS.has(key) && isObject(value)) {
      // Checked one by one: a kind of entry only a later version knows must not drop the rest.
      const readable = Object.entries(value).filter(([id, entry]) =>
        isReadable(key, { [id]: entry }),
      );
      if (readable.length === 0) continue;
      merged[key] = { ...Object.fromEntries(readable), ...(isObject(current) ? current : {}) };
    } else if (current === undefined && isReadable(key, value)) {
      merged[key] = value;
    }
  }
  return merged;
};

const ruleKey = (rule: KeybindingRule) => JSON.stringify([rule.key, rule.when ?? null]);

/** Takes the official shortcuts for every command still on its default here. */
const mergeKeybindings = (
  official: ReadonlyArray<KeybindingRule>,
  mine: ReadonlyArray<KeybindingRule>,
): ReadonlyArray<KeybindingRule> => {
  const officialByCommand = Map.groupBy(official, (rule) => rule.command);
  const mineByCommand = Map.groupBy(mine, (rule) => rule.command);
  const defaultsByCommand = Map.groupBy(DEFAULT_KEYBINDINGS, (rule) => rule.command);
  const isCustomised = (command: KeybindingRule["command"]) => {
    const keys = (rules: ReadonlyArray<KeybindingRule> | undefined) =>
      JSON.stringify((rules ?? []).map(ruleKey).sort());
    const rules = mineByCommand.get(command);
    return rules !== undefined && keys(rules) !== keys(defaultsByCommand.get(command));
  };
  // A later rule wins where two overlap, so the ones customised here go last.
  return [
    ...mine.filter((rule) => !isCustomised(rule.command) && !officialByCommand.has(rule.command)),
    ...official.filter((rule) => !isCustomised(rule.command)),
    ...mine.filter((rule) => isCustomised(rule.command)),
  ].slice(-MAX_KEYBINDINGS_COUNT);
};

const readIfPresent = Effect.fn("SettingsImport.readIfPresent")(function* (filePath: string) {
  const fs = yield* FileSystem.FileSystem;
  return (yield* fs.exists(filePath))
    ? Option.some(yield* fs.readFileString(filePath))
    : Option.none<string>();
});

const readObject = (filePath: string) =>
  readIfPresent(filePath).pipe(
    Effect.flatMap(
      Option.match({ onNone: () => Effect.succeed<JsonObject>({}), onSome: decodeObject }),
    ),
  );

const readRules = (filePath: string) =>
  readIfPresent(filePath).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed<ReadonlyArray<unknown>>([]),
        onSome: decodeList,
      }),
    ),
    Effect.map((entries) =>
      entries.flatMap((entry) => {
        const rule = decodeRuleExit(entry);
        return Exit.isSuccess(rule) ? [rule.value] : [];
      }),
    ),
  );

const importKeybindings = Effect.fn("SettingsImport.importKeybindings")(function* (
  install: OfficialInstall,
) {
  const { keybindingsConfigPath } = yield* ServerConfig.ServerConfig;
  const official = yield* readRules(install.paths.keybindingsConfigPath);
  if (official.length === 0) return;
  const merged = mergeKeybindings(official, yield* readRules(keybindingsConfigPath));
  yield* writeFileStringAtomically({
    filePath: keybindingsConfigPath,
    contents: `${yield* encodeJson(merged)}\n`,
  });
});

const importThemes = Effect.fn("SettingsImport.importThemes")(function* (install: OfficialInstall) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { environmentThemesDir } = yield* ServerConfig.ServerConfig;
  const source = install.paths.environmentThemesDir;
  if (!(yield* fs.exists(source))) return;
  yield* fs.makeDirectory(environmentThemesDir, { recursive: true });
  for (const name of yield* fs.readDirectory(source)) {
    const target = path.join(environmentThemesDir, name);
    if (!(yield* fs.exists(target))) yield* fs.copy(path.join(source, name), target);
  }
});

/** Adds the general settings, the moved projects' own settings, or both. */
export const importSettings = Effect.fn("SettingsImport.importSettings")(function* (
  install: OfficialInstall,
  options: { readonly general: boolean; readonly movedProjects: ReadonlyMap<string, string> },
) {
  const { settingsPath } = yield* ServerConfig.ServerConfig;
  const settings = yield* ServerSettingsService;
  // Holds the lock every save takes, so a change made meanwhile is not lost.
  yield* settings.withSettingsSnapshot(() =>
    Effect.gen(function* () {
      const official = yield* readObject(install.paths.settingsPath);
      const mine = yield* readObject(settingsPath);
      yield* writeFileStringAtomically({
        filePath: settingsPath,
        contents: `${yield* encodeJson(mergeSettings(official, mine, options))}\n`,
      });
    }),
  );
  if (!options.general) return;
  yield* importKeybindings(install);
  yield* importThemes(install);
});

/** The look and layout the official desktop app keeps, which only this app's client can apply. */
export const readClientSettings = Effect.fn("SettingsImport.readClientSettings")(function* (
  install: OfficialInstall,
) {
  const path = yield* Path.Path;
  const raw = yield* readIfPresent(path.join(install.paths.stateDir, CLIENT_SETTINGS_FILE_NAME));
  if (Option.isNone(raw)) return null;
  return yield* decodeClientSettingsJson(raw.value).pipe(Effect.orElseSucceed(() => null));
});

// The keys settings refer to. Signing keys, device links and agent sign-ins stop working in the
// official app once a second app uses or renews them, so they stay behind.
const SHARED_SECRET_PREFIXES = [
  "provider-env-",
  "provider-config-",
  "usage-limit-source-",
  "text-generator-",
  "device-host-",
  "simlock-device-host-",
  "voice-cloud-",
  "source-control-",
  "mcp-env-",
];
const SECRET_SUFFIX = ".bin";
const PROJECT_SECRET_PREFIX = "mcp-project-";

/** The name a key gets here, or null for one that has to stay behind. */
const importedSecretName = (name: string, movedProjects: ReadonlyMap<string, string>) => {
  if (SHARED_SECRET_PREFIXES.some((prefix) => name.startsWith(prefix))) return name;
  for (const [from, to] of movedProjects) {
    const prefix = `${PROJECT_SECRET_PREFIX}${Buffer.from(from).toString("base64url")}-`;
    if (name.startsWith(prefix)) {
      return `${PROJECT_SECRET_PREFIX}${Buffer.from(to).toString("base64url")}-${name.slice(prefix.length)}`;
    }
  }
  return null;
};

/** Copies the keys missing here. Runs before the settings that use them. */
export const importSecrets = Effect.fn("SettingsImport.importSecrets")(function* (
  install: OfficialInstall,
  movedProjects: ReadonlyMap<string, string>,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const { secretsDir } = install.paths;
  if (!(yield* fs.exists(secretsDir))) return 0;
  let copied = 0;
  for (const file of yield* fs.readDirectory(secretsDir)) {
    if (!file.endsWith(SECRET_SUFFIX)) continue;
    const name = importedSecretName(file.slice(0, -SECRET_SUFFIX.length), movedProjects);
    if (name === null || Option.isSome(yield* secrets.get(name))) continue;
    yield* secrets.set(name, yield* fs.readFile(path.join(secretsDir, file)));
    copied += 1;
  }
  return copied;
});
