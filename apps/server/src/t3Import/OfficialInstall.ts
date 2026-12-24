/**
 * Finds the official T3 Code install on this computer and reads what it holds. Never writes to it.
 *
 * `fork/brand.mjs` skips this file, so the folder below stays the official one in builds.
 *
 * @author Braydon (Rainnny)
 */
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { ProjectUpdatePayload } from "@t3tools/contracts/project";
import type { T3ImportChatRange, T3ImportChatsUnavailable } from "@t3tools/contracts/t3Import";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import { BUILD_MIGRATION_HEAD } from "../persistence/Migrations.ts";

const OFFICIAL_HOME = ".t3";

export interface OfficialInstall {
  readonly baseDir: string;
  readonly paths: ServerConfig.ServerDerivedPaths;
}

export interface OfficialProject {
  readonly projectId: ProjectId;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly settings: ProjectUpdatePayload;
}

/** A chat with its forks and subagents, which only make sense together. */
export interface ChatFamily {
  readonly projectId: string;
  readonly updatedAt: string;
  readonly threadIds: ReadonlyArray<string>;
}

export interface OfficialContents {
  readonly projects: ReadonlyArray<OfficialProject>;
  readonly families: ReadonlyArray<ChatFamily>;
  readonly scheduledTaskIds: ReadonlyArray<string>;
  readonly chatsUnavailable: T3ImportChatsUnavailable | null;
}

/** The install, or null when there is none or this app shares its folder. */
export const locate = Effect.fn("OfficialInstall.locate")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const resolveFolder = (folder: string) =>
    fs.realPath(folder).pipe(Effect.orElseSucceed(() => path.resolve(folder)));
  const baseDir = yield* resolveFolder(path.join(yield* HostProcess.HomeDirectory, OFFICIAL_HOME));
  if (baseDir === (yield* resolveFolder(config.baseDir))) return null;
  const paths = yield* ServerConfig.deriveServerPaths(baseDir, undefined);
  const present = yield* Effect.forEach([paths.dbPath, paths.settingsPath], (file) =>
    fs.exists(file).pipe(Effect.orElseSucceed(() => false)),
  );
  return present.includes(true) ? ({ baseDir, paths } satisfies OfficialInstall) : null;
});

const clientLayer = (install: OfficialInstall) =>
  NodeSqliteClient.layer({ filename: install.paths.dbPath, readonly: true, writerWorker: true });

const decodeJsonExit = Schema.decodeUnknownExit(Schema.fromJsonString(Schema.Unknown));
const decodeUpdateExit = Schema.decodeExit(ProjectUpdatePayload);

// One field a later version changed must not cost the project its other settings.
const decodeProjectSettings = (fields: Readonly<Record<string, unknown>>) => {
  const settings: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue;
    const decoded = decodeUpdateExit({ [key]: value });
    if (Exit.isSuccess(decoded)) Object.assign(settings, decoded.value);
  }
  return settings as ProjectUpdatePayload;
};

const parseColumn = (value: unknown) => {
  if (typeof value !== "string") return undefined;
  const parsed = decodeJsonExit(value);
  return Exit.isSuccess(parsed) ? parsed.value : undefined;
};

// Selects every column because which ones exist depends on the version that wrote them.
const readProjects = Effect.fn("OfficialInstall.readProjects")(function* (
  sql: SqlClient.SqlClient,
) {
  const rows = yield* sql<Record<string, unknown>>`
    SELECT * FROM projection_projects WHERE deleted_at IS NULL ORDER BY created_at, project_id
  `;
  return rows.map((row): OfficialProject => ({
    projectId: ProjectId.make(String(row.project_id)),
    title: String(row.title),
    workspaceRoot: String(row.workspace_root),
    settings: decodeProjectSettings({
      projectIcon: parseColumn(row.project_icon_json),
      faviconPath: row.favicon_path,
      defaultThreadEnvMode: row.default_thread_env_mode,
      trackedFolders: parseColumn(row.tracked_folders_json),
      autoPull: row.auto_pull === 1 ? true : undefined,
      pinned: row.pinned_at ? true : undefined,
      archived: row.archived_at ? true : undefined,
    }),
  }));
});

const readFamilies = Effect.fn("OfficialInstall.readFamilies")(function* (
  sql: SqlClient.SqlClient,
) {
  const rows = yield* sql<{
    readonly thread_id: string;
    readonly root_id: string;
    readonly project_id: string;
    readonly updated_at: string;
    readonly listed: number;
  }>`
    SELECT thread_id, project_id, updated_at,
      COALESCE(json_extract(payload_json, '$.lineage.rootThreadId'), thread_id) AS root_id,
      deleted_at IS NULL
        AND json_extract(payload_json, '$.deletedAt') IS NULL
        AND json_extract(payload_json, '$.lineage.relationshipToParent') IS NOT 'subagent'
        AND json_extract(payload_json, '$.lineage.sideChat') IS NOT 1
        AND json_extract(payload_json, '$.lineage.workflowStep') IS NOT 1 AS listed
    FROM orchestration_v2_projection_threads
  `;
  const families = new Map<
    string,
    { projectId: string; updatedAt: string; threadIds: string[]; listed: boolean }
  >();
  for (const row of rows) {
    const family = families.get(row.root_id);
    if (family === undefined) {
      families.set(row.root_id, {
        projectId: row.project_id,
        updatedAt: row.updated_at,
        threadIds: [row.thread_id],
        listed: row.listed === 1,
      });
      continue;
    }
    family.threadIds.push(row.thread_id);
    if (row.thread_id === row.root_id) family.projectId = row.project_id;
    if (row.updated_at > family.updatedAt) family.updatedAt = row.updated_at;
    if (row.listed === 1) family.listed = true;
  }
  return [...families.values()].filter((family) => family.listed);
});

/** Reads the install's projects and chats, without the chats a different version keeps unreadable. */
export const read = Effect.fn("OfficialInstall.read")(function* (install: OfficialInstall) {
  const fs = yield* FileSystem.FileSystem;
  const nothing: OfficialContents = {
    projects: [],
    families: [],
    scheduledTaskIds: [],
    chatsUnavailable: "older",
  };
  if (!(yield* fs.exists(install.paths.dbPath))) return nothing;
  return yield* Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const tables = new Set(
      (yield* sql<{ readonly name: string }>`
        SELECT name FROM sqlite_master WHERE type = 'table'
      `).map((row) => row.name),
    );
    if (!tables.has("projection_projects")) return nothing;
    const projects = yield* readProjects(sql);
    if (!tables.has("orchestration_v2_projection_threads")) return { ...nothing, projects };
    const [head] = yield* sql<{ readonly id: number | null }>`
      SELECT MAX(migration_id) AS id FROM effect_sql_migrations
    `;
    if ((head?.id ?? 0) > BUILD_MIGRATION_HEAD) {
      return { ...nothing, projects, chatsUnavailable: "newer" as const };
    }
    const tasks = tables.has("scheduled_tasks")
      ? yield* sql<{ readonly task_id: string }>`SELECT task_id FROM scheduled_tasks`
      : [];
    return {
      projects,
      families: yield* readFamilies(sql),
      scheduledTaskIds: tasks.map((task) => task.task_id),
      chatsUnavailable: null,
    } satisfies OfficialContents;
  }).pipe(Effect.provide(clientLayer(install)));
});

const RANGE_DAYS: Record<T3ImportChatRange, number | null> = {
  all: null,
  "90-days": 90,
  "30-days": 30,
};

/** Chats used within the range that this app has no part of yet. One deleted here counts as known. */
export const chatsToMove = Effect.fn("OfficialInstall.chatsToMove")(function* (
  families: ReadonlyArray<ChatFamily>,
  knownThreadIds: ReadonlySet<string>,
  range: T3ImportChatRange,
) {
  const days = RANGE_DAYS[range];
  const since =
    days === null ? "" : DateTime.formatIso(DateTime.subtract(yield* DateTime.now, { days }));
  return families.filter(
    (family) =>
      family.updatedAt >= since &&
      !family.threadIds.some((threadId) => knownThreadIds.has(threadId)),
  );
});
