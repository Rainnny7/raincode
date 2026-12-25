/**
 * Copies chats out of the official database into a staging database that this app's own migrations
 * then bring up to date. Runs while the server works, so only the final merge needs a restart.
 *
 * @author Braydon (Rainnny)
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as NodeURL from "node:url";

import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import { rebuildMessageSearch } from "../orchestration-v2/messageSearchIndex.ts";
import { checkMigrations, BUILD_MIGRATION_HEAD, runMigrations } from "../persistence/Migrations.ts";
import type { ChatFamily } from "./OfficialInstall.ts";

/** The threads the merge takes from the staging database. */
export const STAGED_THREADS_TABLE = "t3_import_threads";

const FAMILIES_PER_BATCH = 25;
const TRANSFERS_TABLE = "orchestration_v2_projection_context_transfers";
const SESSIONS_TABLE = "orchestration_v2_projection_provider_sessions";
const BINDINGS_TABLE = "orchestration_v2_projection_provider_session_bindings";
const FTS5_SHADOW_SUFFIXES = ["_data", "_idx", "_content", "_docsize", "_config"];

const OTHER_CHAT_TABLES = new Set([
  "orchestration_v2_turn_item_positions",
  "orchestration_v2_legacy_imports",
  "mcp_app_model_context",
]);

/** Tables whose rows are part of a chat. The rest is queued work, sign-ins and app state. */
export const isChatTable = (name: string) =>
  name.startsWith("orchestration_v2_projection_") ||
  name.startsWith("projection_thread") ||
  OTHER_CHAT_TABLES.has(name);

const encodeIds = Schema.encodeSync(Schema.fromJsonString(Schema.Array(Schema.String)));

// Every kind startup recovery resumes. The record fails typecheck when a kind is added.
const RECOVERY_KINDS = Object.keys({
  "queued-runs": true,
  runtime: true,
  "restart-continuations": true,
  "subagent-results": true,
  "delegated-completions": true,
  "unread-steers": true,
} satisfies Record<
  ProjectionStore.ProjectionRecoveryKind,
  true
>) as ReadonlyArray<ProjectionStore.ProjectionRecoveryKind>;

export interface StageInput {
  readonly sourcePath: string;
  readonly stagingPath: string;
  readonly families: ReadonlyArray<ChatFamily>;
  /** Project ids that differ here, because the folder already was a project. */
  readonly renamedProjects: ReadonlyMap<string, string>;
  readonly scheduledTasks: boolean;
  readonly onCopied: (families: number) => Effect.Effect<void>;
}

const readChatTables = Effect.fn("ChatStaging.readChatTables")(function* (schema: string) {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<{ readonly name: string }>`
    SELECT m.name FROM ${sql(schema)}.sqlite_master m, pragma_table_info(m.name, ${schema}) c
    WHERE m.type = 'table' AND c.name = 'thread_id'
  `;
  return rows.map((row) => row.name).filter(isChatTable);
});

/** Deletes what belongs to no staged thread, so the merge can take each table whole. */
export const keepStagedThreads = Effect.fn("ChatStaging.keepStagedThreads")(function* (
  schema: "main" | "staged",
) {
  const sql = yield* SqlClient.SqlClient;
  const table = (name: string) => sql`${sql(schema)}.${sql(name)}`;
  const left = (name: string, column: string) => sql`${sql(column)} IN (
    SELECT DISTINCT ${sql(column)} FROM ${table(name)}
    EXCEPT SELECT thread_id FROM ${table(STAGED_THREADS_TABLE)}
  )`;
  for (const name of yield* readChatTables(schema)) {
    if (name === SESSIONS_TABLE) continue;
    yield* sql`DELETE FROM ${table(name)} WHERE ${left(name, "thread_id")}`;
  }
  // Chats can share a session.
  yield* sql`
    DELETE FROM ${table(SESSIONS_TABLE)} WHERE ${left(SESSIONS_TABLE, "thread_id")}
      AND provider_session_id NOT IN (SELECT provider_session_id FROM ${table(BINDINGS_TABLE)})
  `;
  yield* sql`
    DELETE FROM ${table(TRANSFERS_TABLE)}
    WHERE ${left(TRANSFERS_TABLE, "source_thread_id")} OR ${left(TRANSFERS_TABLE, "target_thread_id")}
  `;
  yield* sql`
    DELETE FROM ${table("orchestration_events")}
    WHERE aggregate_kind <> 'thread' OR ${left("orchestration_events", "stream_id")}
  `;
});

// SQLite copies a table into an empty one of the same shape page by page, finished indexes
// included, but only for a bare `SELECT *`.
const copyEveryChat = Effect.fn("ChatStaging.copyEveryChat")(function* (
  input: StageInput,
  chatTables: ReadonlyArray<string>,
) {
  const sql = yield* SqlClient.SqlClient;
  const fs = yield* FileSystem.FileSystem;
  const [size] = yield* sql<{ readonly page_size: number }>`PRAGMA src.page_size`;
  const [pages] = yield* sql<{ readonly page_count: number }>`PRAGMA src.page_count`;
  const [free] = yield* sql<{ readonly freelist_count: number }>`PRAGMA src.freelist_count`;
  const bytes =
    (size?.page_size ?? 0) * ((pages?.page_count ?? 0) - (free?.freelist_count ?? 0)) || 1;
  const total = input.families.length;
  const reportProgress = fs.stat(input.stagingPath).pipe(
    Effect.flatMap((info) =>
      input.onCopied(Math.min(total, Math.floor((total * Number(info.size)) / bytes))),
    ),
    Effect.ignore,
    Effect.repeat(Schedule.spaced("500 millis")),
  );
  yield* Effect.forEach(
    [...chatTables, TRANSFERS_TABLE, "orchestration_events"],
    (name) => sql`INSERT INTO main.${sql(name)} SELECT * FROM src.${sql(name)}`,
    { discard: true },
  ).pipe(Effect.raceFirst(Effect.andThen(reportProgress, Effect.never)));
  yield* keepStagedThreads("main");
  yield* input.onCopied(total);
});

const copySelectedChats = Effect.fn("ChatStaging.copySelectedChats")(function* (
  input: StageInput,
  chatTables: ReadonlyArray<string>,
) {
  const sql = yield* SqlClient.SqlClient;
  let copied = 0;
  while (copied < input.families.length) {
    const batch = input.families.slice(copied, copied + FAMILIES_PER_BATCH);
    const ids = encodeIds(batch.flatMap((family) => family.threadIds));
    const inBatch = sql`IN (SELECT value FROM json_each(${ids}))`;
    for (const name of chatTables) {
      if (name === SESSIONS_TABLE) continue;
      yield* sql`INSERT INTO main.${sql(name)} SELECT * FROM src.${sql(name)} WHERE thread_id ${inBatch}`;
    }
    // Chats can share a session.
    yield* sql`
      INSERT OR IGNORE INTO main.${sql(SESSIONS_TABLE)}
      SELECT * FROM src.${sql(SESSIONS_TABLE)}
      WHERE thread_id ${inBatch} OR provider_session_id IN (
        SELECT provider_session_id FROM src.${sql(BINDINGS_TABLE)} WHERE thread_id ${inBatch}
      )
    `;
    yield* sql`
      INSERT INTO main.orchestration_events
      SELECT * FROM src.orchestration_events
      WHERE aggregate_kind = 'thread' AND stream_id ${inBatch}
    `;
    copied += batch.length;
    yield* input.onCopied(copied);
  }
  yield* sql`
    INSERT INTO main.${sql(TRANSFERS_TABLE)} SELECT * FROM src.${sql(TRANSFERS_TABLE)}
    WHERE source_thread_id IN (SELECT thread_id FROM main.${sql(STAGED_THREADS_TABLE)})
      AND target_thread_id IN (SELECT thread_id FROM main.${sql(STAGED_THREADS_TABLE)})
  `;
});

const copyChats = Effect.fn("ChatStaging.copyChats")(function* (input: StageInput) {
  const sql = yield* SqlClient.SqlClient;
  const schema = yield* sql<{
    readonly type: string;
    readonly name: string;
    readonly sql: string;
  }>`
    SELECT type, name, sql FROM src.sqlite_master
    WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
  `;
  // FTS5 creates its own shadow tables.
  const virtualTables = schema.filter((entry) => /^CREATE VIRTUAL TABLE/i.test(entry.sql));
  const tables = schema.filter(
    (entry) =>
      entry.type === "table" &&
      !virtualTables.some((virtual) =>
        FTS5_SHADOW_SUFFIXES.some((suffix) => entry.name === `${virtual.name}${suffix}`),
      ),
  );
  const createIndexes = Effect.forEach(
    schema.filter((entry) => entry.type === "index"),
    (index) => sql.unsafe(index.sql).unprepared,
    { discard: true },
  );
  for (const table of tables) yield* sql.unsafe(table.sql).unprepared;
  yield* sql`INSERT INTO main.effect_sql_migrations SELECT * FROM src.effect_sql_migrations`;
  yield* sql`INSERT INTO main.projection_projects SELECT * FROM src.projection_projects`;
  if (input.scheduledTasks) {
    yield* sql`INSERT INTO main.scheduled_tasks SELECT * FROM src.scheduled_tasks`;
  }
  const ids = encodeIds(input.families.flatMap((family) => family.threadIds));
  yield* sql`CREATE TABLE main.${sql(STAGED_THREADS_TABLE)} (thread_id TEXT PRIMARY KEY) WITHOUT ROWID`;
  yield* sql`INSERT INTO main.${sql(STAGED_THREADS_TABLE)} SELECT value FROM json_each(${ids})`;

  const [threads] = yield* sql<{ readonly all: number; readonly selected: number }>`
    SELECT (SELECT COUNT(*) FROM src.orchestration_v2_projection_threads) AS "all",
      (SELECT COUNT(*) FROM main.${sql(STAGED_THREADS_TABLE)}) AS selected
  `;
  const chatTables = yield* readChatTables("src");
  if (threads !== undefined && threads.selected >= threads.all / 2) {
    yield* createIndexes;
    yield* copyEveryChat(input, chatTables);
  } else {
    yield* copySelectedChats(input, chatTables);
    yield* createIndexes;
  }
  return schema.filter((entry) => entry.type === "trigger");
});

const migrateStaging = Effect.fn("ChatStaging.migrateStaging")(function* (
  triggers: ReadonlyArray<{ readonly name: string; readonly sql: string }>,
) {
  const sql = yield* SqlClient.SqlClient;
  if ((yield* checkMigrations()).latest === BUILD_MIGRATION_HEAD) return;
  // Migrations expect the search index and the counts the triggers keep.
  for (const trigger of triggers) yield* sql.unsafe(trigger.sql).unprepared;
  yield* rebuildMessageSearch(sql);
  yield* sql`PRAGMA foreign_keys = ON`;
  yield* runMigrations();
  for (const { name } of yield* sql<{ readonly name: string }>`
    SELECT name FROM sqlite_master WHERE type = 'trigger'
  `) {
    yield* sql`DROP TRIGGER ${sql(name)}`;
  }
});

// Both apps keep the chat, so nothing it left running, watching or waiting may start again here.
const detachFromSource = Effect.fn("ChatStaging.detachFromSource")(function* (
  renamedProjects: StageInput["renamedProjects"],
) {
  const sql = yield* SqlClient.SqlClient;
  const threads = sql("orchestration_v2_projection_threads");
  for (const [from, to] of renamedProjects) {
    yield* sql`
      UPDATE ${threads} SET project_id = ${to}, payload_json = json_set(payload_json, '$.projectId', ${to})
      WHERE project_id = ${from}
    `;
    yield* sql`UPDATE projection_threads SET project_id = ${to} WHERE project_id = ${from}`;
    yield* sql`UPDATE scheduled_tasks SET project_id = ${to} WHERE project_id = ${from}`;
    yield* sql`
      UPDATE orchestration_events SET payload_json = json_set(payload_json, '$.projectId', ${to})
      WHERE json_extract(payload_json, '$.projectId') = ${from}
    `;
  }
  yield* sql`
    UPDATE ${sql(SESSIONS_TABLE)}
    SET status = 'stopped', payload_json = json_set(payload_json, '$.status', 'stopped')
    WHERE status <> 'stopped'
  `;
  yield* sql`
    UPDATE ${threads} SET payload_json = json_set(payload_json, '$.limitRecovery.autoResume', json('false'))
    WHERE json_extract(payload_json, '$.limitRecovery.autoResume') IS 1
  `;
  yield* sql`
    UPDATE ${threads}
    SET payload_json = json_set(payload_json, '$.pullRequests', json((
      SELECT json_group_array(json_remove(link.value, '$.watch') ORDER BY link.key)
      FROM json_each(payload_json, '$.pullRequests') AS link)))
    WHERE EXISTS (
      SELECT 1 FROM json_each(payload_json, '$.pullRequests') AS link
      WHERE json_extract(link.value, '$.watch') IS NOT NULL)
  `;
});

/** Threads this server would resume by itself. */
const resumableThreads = Effect.fn("ChatStaging.resumableThreads")(function* () {
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const threadIds = yield* Effect.forEach(RECOVERY_KINDS, (kind) =>
    projections.getRecoveryThreadIds(kind),
  );
  return new Set<string>(threadIds.flat());
});

/** Leaves the chats an agent still works in behind, and returns the ones ready to merge. */
const leaveBusyChats = Effect.fn("ChatStaging.leaveBusyChats")(function* (
  families: ReadonlyArray<ChatFamily>,
) {
  const sql = yield* SqlClient.SqlClient;
  const resumable = yield* resumableThreads();
  const isBusy = (family: ChatFamily) => family.threadIds.some((id) => resumable.has(id));
  const busy = families.filter(isBusy);
  if (busy.length > 0) {
    const ids = encodeIds(busy.flatMap((family) => family.threadIds));
    yield* sql`
      DELETE FROM ${sql(STAGED_THREADS_TABLE)} WHERE thread_id IN (SELECT value FROM json_each(${ids}))
    `;
    yield* keepStagedThreads("main");
  }
  return { ready: families.filter((family) => !isBusy(family)), busyChats: busy.length };
});

export const stage = Effect.fn("ChatStaging.stage")(function* (input: StageInput) {
  const sql = yield* SqlClient.SqlClient;
  // A failed copy is thrown away whole, so it needs neither a journal nor syncs.
  yield* sql`PRAGMA journal_mode = OFF`;
  yield* sql`PRAGMA synchronous = OFF`;
  yield* sql`PRAGMA cache_size = -65536`;
  // Tables with checked foreign keys are copied row by row.
  yield* sql`PRAGMA foreign_keys = OFF`;
  yield* sql`ATTACH DATABASE ${`${NodeURL.pathToFileURL(input.sourcePath).href}?mode=ro`} AS src`;
  // One transaction reads one moment of a database the official app may be writing.
  const triggers = yield* sql.withTransaction(copyChats(input));
  yield* sql`DETACH DATABASE src`;
  yield* migrateStaging(triggers);
  yield* detachFromSource(input.renamedProjects);
  return yield* leaveBusyChats(input.families).pipe(
    // Without `local` this is the running server's store, which reads its own database.
    Effect.provide(ProjectionStore.layer, { local: true }),
  );
});
