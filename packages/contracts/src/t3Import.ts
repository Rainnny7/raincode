/**
 * Moving projects, chats and settings from an official T3 Code install on the same computer.
 *
 * @author Braydon (Rainnny)
 */
import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";

import { EnvironmentAuthorizationError } from "./auth.ts";
import { NonNegativeInt, ProjectId } from "./baseSchemas.ts";
import { ClientSettingsSchema } from "./settings.ts";

export const T3ImportChatRange = Schema.Literals(["all", "90-days", "30-days"]);
export type T3ImportChatRange = typeof T3ImportChatRange.Type;

export const T3ImportProject = Schema.Struct({
  projectId: ProjectId,
  title: Schema.String,
  workspaceRoot: Schema.String,
  /** False when its folder is gone, which leaves nothing here for its chats to belong to. */
  folderExists: Schema.Boolean,
  /** Chats this app does not have yet, per range. */
  newChats: Schema.Record(T3ImportChatRange, NonNegativeInt),
});
export type T3ImportProject = typeof T3ImportProject.Type;

/**
 * Why chats and scheduled tasks have to stay behind: `newer` was written by a later version than
 * this build can read, `older` still has to be opened once by a current T3 Code.
 */
export const T3ImportChatsUnavailable = Schema.Literals(["newer", "older"]);
export type T3ImportChatsUnavailable = typeof T3ImportChatsUnavailable.Type;

export const T3ImportInstall = Schema.Struct({
  projects: Schema.Array(T3ImportProject),
  sizeBytes: Schema.Number,
  scheduledTasks: NonNegativeInt,
  chatsUnavailable: Schema.NullOr(T3ImportChatsUnavailable),
  /** Whether something starts the server again after chats are added, or the user has to. */
  restartsItself: Schema.Boolean,
});
export type T3ImportInstall = typeof T3ImportInstall.Type;

export const T3ImportSelection = Schema.Struct({
  settings: Schema.Boolean,
  savedKeys: Schema.Boolean,
  projectIds: Schema.Array(ProjectId),
  /** Null moves the projects without their chats. */
  chats: Schema.NullOr(T3ImportChatRange),
  scheduledTasks: Schema.Boolean,
});
export type T3ImportSelection = typeof T3ImportSelection.Type;

export const T3ImportResult = Schema.Struct({
  settings: Schema.Boolean,
  savedKeys: NonNegativeInt,
  projects: NonNegativeInt,
  chats: NonNegativeInt,
  /** Left behind because an agent was still working in them. */
  busyChats: NonNegativeInt,
  scheduledTasks: NonNegativeInt,
  /** Left behind because their project or chat did not move. */
  skippedTasks: NonNegativeInt,
});
export type T3ImportResult = typeof T3ImportResult.Type;

export const T3ImportFailure = Schema.Literals(["disk-space", "in-use", "failed"]);
export type T3ImportFailure = typeof T3ImportFailure.Type;

export const T3ImportStatus = Schema.Union([
  Schema.TaggedStruct("Idle", {}),
  Schema.TaggedStruct("Preparing", {}),
  Schema.TaggedStruct("CopyingChats", { copied: NonNegativeInt, total: NonNegativeInt }),
  Schema.TaggedStruct("Restarting", {}),
  Schema.TaggedStruct("Done", { result: T3ImportResult }),
  Schema.TaggedStruct("Failed", { reason: T3ImportFailure }),
]);
export type T3ImportStatus = typeof T3ImportStatus.Type;

export const T3ImportStartResult = Schema.Struct({
  /** The official app's look and sidebar choices, which only a client can apply to itself. */
  clientSettings: Schema.NullOr(ClientSettingsSchema),
});
export type T3ImportStartResult = typeof T3ImportStartResult.Type;

export class T3ImportError extends Schema.TaggedError<T3ImportError>()("T3ImportError", {
  reason: Schema.Literals(["not-found", "already-running", "failed"]),
}) {
  override get message(): string {
    switch (this.reason) {
      case "not-found":
        return "No official install was found on this computer.";
      case "already-running":
        return "A move from the official app is already running.";
      case "failed":
        return "Could not move data from the official app.";
    }
  }
}

/** Spread into `WS_METHODS`. */
export const T3_IMPORT_WS_METHODS = {
  t3ImportInspect: "t3Import.inspect",
  t3ImportStart: "t3Import.start",
  t3ImportStatus: "t3Import.status",
} as const;

/** Spread into `WsRpcGroup`. */
export const T3_IMPORT_RPCS = [
  Rpc.make(T3_IMPORT_WS_METHODS.t3ImportInspect, {
    payload: Schema.Struct({}),
    success: Schema.NullOr(T3ImportInstall),
    error: Schema.Union([T3ImportError, EnvironmentAuthorizationError]),
  }),
  Rpc.make(T3_IMPORT_WS_METHODS.t3ImportStart, {
    payload: T3ImportSelection,
    success: T3ImportStartResult,
    error: Schema.Union([T3ImportError, EnvironmentAuthorizationError]),
  }),
  Rpc.make(T3_IMPORT_WS_METHODS.t3ImportStatus, {
    payload: Schema.Struct({}),
    success: T3ImportStatus,
    stream: true,
    error: EnvironmentAuthorizationError,
  }),
] as const;
