/**
 * Moving chats between two real databases, with the server's own projection store in scope as it is
 * in the app.
 *
 * @author Braydon (Rainnny)
 */
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";

import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import { runMigrations } from "../persistence/Migrations.ts";
import { mergeStaged } from "./ChatMerge.ts";
import { stage } from "./ChatStaging.ts";

const at = "2026-12-01T00:00:00.000Z";

const insertChat = Effect.fn("insertChat")(function* (
  id: string,
  title: string,
  runStatus: "completed" | "queued" | "running",
) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`INSERT INTO orchestration_v2_projection_threads (
    thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
    created_at, updated_at, payload_json
  ) VALUES (${id}, 'project', ${title}, 'codex', 'full-access', 'default', ${at}, ${at}, '{}')`;
  yield* sql`INSERT INTO orchestration_v2_projection_runs (
    run_id, thread_id, ordinal, provider, status, requested_at, payload_json
  ) VALUES (${`run-${id}`}, ${id}, 1, 'codex', ${runStatus}, ${at}, '{}')`;
  yield* sql`INSERT INTO orchestration_events (
    event_id, aggregate_kind, stream_id, stream_version, event_type, occurred_at, actor_kind,
    payload_json, metadata_json
  ) VALUES (${`${title}-${id}`}, 'thread', ${id}, 1, 'thread.created', ${at}, 'client', '{}', '{}')`;
});

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layerDigest))("ChatMerge", (it) => {
  it.effect("adds idle chats and leaves working and already known ones alone", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "t3-import-" });
      const database = (name: string) =>
        NodeSqliteClient.layer({ filename: path.join(folder, name) });

      yield* Effect.gen(function* () {
        yield* runMigrations();
        yield* insertChat("idle", "official", "completed");
        yield* insertChat("running", "official", "running");
        yield* insertChat("queued", "official", "queued");
        yield* insertChat("known", "official", "completed");
      }).pipe(Effect.provide(database("official.sqlite")));

      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* runMigrations();
        yield* insertChat("known", "own", "completed");

        const staged = yield* stage({
          sourcePath: path.join(folder, "official.sqlite"),
          stagingPath: path.join(folder, "staging.sqlite"),
          families: ["idle", "running", "queued", "known"].map((id) => ({
            projectId: "project",
            updatedAt: at,
            threadIds: [id],
          })),
          renamedProjects: new Map(),
          scheduledTasks: false,
          onCopied: () => Effect.void,
        }).pipe(Effect.provide(database("staging.sqlite")));
        assert.equal(staged.busyChats, 2);

        yield* mergeStaged(path.join(folder, "staging.sqlite"));
        assert.deepEqual(
          yield* sql`SELECT thread_id, title FROM orchestration_v2_projection_threads ORDER BY 1`,
          [
            { thread_id: "idle", title: "official" },
            { thread_id: "known", title: "own" },
          ],
        );
        assert.deepEqual(yield* sql`SELECT event_id FROM orchestration_events ORDER BY sequence`, [
          { event_id: "own-known" },
          { event_id: "official-idle" },
        ]);
      }).pipe(
        Effect.provide(ProjectionStore.layer.pipe(Layer.provideMerge(database("own.sqlite")))),
      );
    }),
  );
});
