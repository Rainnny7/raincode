/**
 * Adds staged chats to this app's own database between two server runs, when nothing else has the
 * database open and no client can see half of a move.
 *
 * @author Braydon (Rainnny)
 */
import { type T3ImportResult, T3ImportStatus } from "@t3tools/contracts/t3Import";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as NodeURL from "node:url";

import { rebuildMessageSearch } from "../orchestration-v2/messageSearchIndex.ts";
import { ORCHESTRATION_V2_PROJECTION_SCHEMA_VERSION } from "../orchestration-v2/ProjectionStore.ts";
import { isDatabaseBusy } from "../persistence/Migrations.ts";
import { EVENT_LOG_PRUNED_THROUGH } from "../persistence/OrchestrationEventStore.ts";
import * as ServerOwnership from "../serverOwnership.ts";
import { isChatTable, STAGED_THREADS_TABLE } from "./ChatStaging.ts";

interface MergeRequest {
  /** What moved while the server still ran; the merge adds the chats and scheduled tasks. */
  readonly result: T3ImportResult;
  /** Null when nothing starts this server again. */
  readonly restart: Effect.Effect<void> | null;
}

// Only the server run that staged the chats may hand them over. A crash drops the request.
export const MergeOnExit = Context.Reference<Deferred.Deferred<MergeRequest> | null>(
  "t3/t3Import/ChatMerge/MergeOnExit",
  { defaultValue: () => null },
);

type MergePaths = {
  readonly dbPath: string;
  readonly stateDir: string;
  readonly serverRuntimeStatePath: string;
};

export const stagingPath = (path: Path.Path, stateDir: string) =>
  path.join(stateDir, "t3-import.sqlite");

/** Carries the outcome over the restart to the next server run. */
export const outcomePath = (path: Path.Path, stateDir: string) =>
  path.join(stateDir, "t3-import-outcome.json");

export const T3ImportStatusJson = Schema.fromJsonString(T3ImportStatus);
const encodeStatus = Schema.encodeEffect(T3ImportStatusJson);

export const removeStaging = Effect.fn("ChatMerge.removeStaging")(function* (stateDir: string) {
  const fs = yield* FileSystem.FileSystem;
  const staging = stagingPath(yield* Path.Path, stateDir);
  yield* Effect.forEach(["", "-journal", "-wal", "-shm"], (suffix) =>
    fs.remove(staging + suffix, { force: true }),
  );
});

// The unary plus keeps SQLite scanning in insertion order: nearly every staged row moves.
const isMoving = (column: string) => `+${column} IN (SELECT thread_id FROM temp.moving)`;

const rowFilter = (table: string) => {
  switch (table) {
    case "orchestration_v2_projection_provider_sessions":
      return `${isMoving("thread_id")} OR provider_session_id IN (
        SELECT provider_session_id FROM staged.orchestration_v2_projection_provider_session_bindings
        WHERE ${isMoving("thread_id")})`;
    case "orchestration_v2_projection_context_transfers":
      return `${isMoving("source_thread_id")} AND ${isMoving("target_thread_id")}`;
    case "orchestration_events":
      return `aggregate_kind = 'thread' AND ${isMoving("stream_id")}`;
    case "scheduled_tasks":
      return `project_id IN (SELECT project_id FROM main.projection_projects WHERE deleted_at IS NULL)
        AND (thread_id IS NULL OR thread_id IN (
          SELECT thread_id FROM main.orchestration_v2_projection_threads WHERE deleted_at IS NULL))`;
    default:
      return isMoving("thread_id");
  }
};

// Tasks arrive paused: the official app still runs its own copy of each.
const TASK_VALUES: Readonly<Record<string, string>> = {
  enabled: "0",
  next_run_at: "NULL",
  pending_outcome_thread_id: "NULL",
  pending_outcome_message_id: "NULL",
  last_run_queued: "0",
};

const eventValues = (offset: number): Readonly<Record<string, string>> => ({
  sequence: `sequence + ${offset}`,
  payload_json: `CASE
    WHEN event_type IN ('subagent.updated', 'turn-item.updated')
      AND json_type(payload_json, '$.promptSequence') = 'integer'
    THEN json_set(payload_json, '$.promptSequence', json_extract(payload_json, '$.promptSequence') + ${offset})
    ELSE payload_json END`,
});

/** Copies the staged rows in, all or nothing. Returns how many scheduled tasks came along. */
export const mergeStaged = Effect.fn("ChatMerge.mergeStaged")(function* (staging: string) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ATTACH DATABASE ${`${NodeURL.pathToFileURL(staging).href}?mode=ro`} AS staged`;
  return yield* sql.withTransaction(
    Effect.gen(function* () {
      // The rows bring their own counts and search text, which the triggers would add twice.
      const triggers = yield* sql<{ readonly name: string; readonly sql: string }>`
        SELECT name, sql FROM main.sqlite_master WHERE type = 'trigger'
      `;
      for (const { name } of triggers) yield* sql`DROP TRIGGER ${sql(name)}`;
      yield* sql`
        CREATE TEMP TABLE moving AS SELECT thread_id FROM staged.${sql(STAGED_THREADS_TABLE)}
        WHERE thread_id NOT IN (SELECT thread_id FROM main.orchestration_v2_projection_threads)
      `;
      yield* sql`CREATE UNIQUE INDEX temp.moving_thread_idx ON moving (thread_id)`;
      const [last] = yield* sql<{ readonly sequence: number }>`
        SELECT MAX(
          COALESCE((SELECT MAX(sequence) FROM main.orchestration_events), 0),
          COALESCE((SELECT seq FROM main.sqlite_sequence WHERE name = 'orchestration_events'), 0)
        ) AS sequence
      `;
      const offset = last?.sequence ?? 0;

      const columns = yield* sql<{ readonly table: string; readonly column: string }>`
        SELECT m.name AS "table", c.name AS "column"
        FROM main.sqlite_master m, pragma_table_info(m.name, 'main') c
        WHERE m.type = 'table'
      `;
      const columnsByTable = Map.groupBy(columns, (row) => row.table);
      const copy = (table: string, values: Readonly<Record<string, string>> = {}) => {
        const names = (columnsByTable.get(table) ?? []).map((row) => row.column);
        return sql.unsafe(`
          INSERT OR IGNORE INTO main."${table}" (${names.map((name) => `"${name}"`).join(", ")})
          SELECT ${names.map((name) => values[name] ?? `"${name}"`).join(", ")}
          FROM staged."${table}" WHERE ${rowFilter(table)}
        `).unprepared;
      };
      for (const [table, tableColumns] of columnsByTable) {
        if (!isChatTable(table)) continue;
        if (tableColumns.some((row) => /^(?:source_)?thread_id$/.test(row.column))) {
          yield* copy(table);
        }
      }
      yield* copy("orchestration_events", eventValues(offset));
      yield* copy("scheduled_tasks", TASK_VALUES);
      const [tasks] = yield* sql<{ readonly count: number }>`SELECT changes() AS count`;

      // Reporting the whole log as pruned makes every client load the new chats from a snapshot.
      const now = DateTime.formatIso(yield* DateTime.now);
      for (const marker of ["thread-projections", EVENT_LOG_PRUNED_THROUGH]) {
        yield* sql`
          INSERT INTO orchestration_v2_projection_metadata
            (projection_name, schema_version, last_sequence, updated_at)
          SELECT ${marker}, ${ORCHESTRATION_V2_PROJECTION_SCHEMA_VERSION},
            COALESCE(MAX(sequence), 0), ${now} FROM orchestration_events WHERE true
          ON CONFLICT (projection_name) DO UPDATE SET
            last_sequence = excluded.last_sequence, updated_at = excluded.updated_at
        `;
      }
      for (const trigger of triggers) yield* sql.unsafe(trigger.sql).unprepared;
      yield* rebuildMessageSearch(sql);
      return tasks?.count ?? 0;
    }),
  );
});

const mergeOffline = Effect.fn("ChatMerge.mergeOffline")(
  function* (paths: MergePaths) {
    const staging = stagingPath(yield* Path.Path, paths.stateDir);
    return yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`PRAGMA busy_timeout = 0`;
      yield* sql`PRAGMA main.locking_mode = EXCLUSIVE`;
      // Through the WAL every added row would be written twice. The server turns it on again.
      yield* sql`PRAGMA main.journal_mode = DELETE`;
      yield* sql`BEGIN EXCLUSIVE`;
      yield* sql`COMMIT`;
      yield* sql`PRAGMA synchronous = NORMAL`;
      yield* sql`PRAGMA cache_size = -262144`;
      return yield* mergeStaged(staging);
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: paths.dbPath })));
  },
  // Stopping halfway would only roll back what the user asked for.
  Effect.uninterruptible,
);

const runMerge = Effect.fn("ChatMerge.runMerge")(
  function* (paths: MergePaths, request: MergeRequest) {
    const fs = yield* FileSystem.FileSystem;
    yield* Effect.logInfo(
      "Adding chats from the official app before the restart. This can take minutes.",
    );
    const status = yield* ServerOwnership.holdServerOwnershipLock(
      paths.serverRuntimeStatePath,
    ).pipe(
      Effect.andThen(mergeOffline(paths)),
      Effect.scoped,
      // Worker threads and agent processes can hold the file for a moment after the server stops.
      Effect.retry({
        times: 10,
        while: (error) => error._tag === "ServerAlreadyRunningError" || isDatabaseBusy(error),
        schedule: Schedule.spaced("1 second"),
      }),
      Effect.map((scheduledTasks): T3ImportStatus => ({
        _tag: "Done",
        result: {
          ...request.result,
          scheduledTasks,
          skippedTasks: request.result.skippedTasks - scheduledTasks,
        },
      })),
      Effect.catch((error) =>
        Effect.logWarning("Adding chats from the official app failed", { error }).pipe(
          Effect.as<T3ImportStatus>({
            _tag: "Failed",
            reason:
              error._tag === "ServerAlreadyRunningError" || isDatabaseBusy(error)
                ? "in-use"
                : "failed",
          }),
        ),
      ),
    );
    yield* fs.writeFileString(
      outcomePath(yield* Path.Path, paths.stateDir),
      yield* encodeStatus(status),
    );
    yield* removeStaging(paths.stateDir);
  },
  Effect.catchCause((cause) =>
    Effect.logWarning("Adding chats from the official app failed", { cause }),
  ),
);

/** Runs the server, then a merge it asked for on its way out, then whatever starts it again. */
export const withMergeOnExit = Effect.fnUntraced(function* <E, R>(
  paths: MergePaths,
  server: Effect.Effect<void, E, R>,
) {
  const pending = yield* Deferred.make<MergeRequest>();
  const request = yield* Effect.raceFirst(
    server.pipe(Effect.provideService(MergeOnExit, pending), Effect.as(null)),
    // Clients get to see the restart coming before their connection closes.
    Deferred.await(pending).pipe(Effect.tap(() => Effect.sleep("500 millis"))),
  );
  if (request === null) return;
  yield* runMerge(paths, request);
  if (request.restart === null) {
    yield* Effect.logInfo(
      "Finished adding chats from the official app. Start the server again to use them.",
    );
    return;
  }
  yield* request.restart;
});
