/**
 * Moves the chosen parts of an official T3 Code install into this app. Projects, settings and keys
 * go in while the server runs; chats and scheduled tasks are staged, then merged on a restart.
 *
 * @author Braydon (Rainnny)
 */
import { CommandId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  T3_IMPORT_WS_METHODS,
  T3ImportError,
  type T3ImportInstall,
  type T3ImportResult,
  type T3ImportSelection,
  type T3ImportStartResult,
  type T3ImportStatus,
} from "@t3tools/contracts/t3Import";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import { normalizeProjectPathForComparison } from "@t3tools/shared/path";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as SqlClient from "effect/sql/SqlClient";

import {
  parseThreadSegmentFromAttachmentId,
  toSafeThreadAttachmentSegment,
} from "../attachmentStore.ts";
import type * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import { checkReclaimSpace } from "../persistence/DatabaseMaintenance.ts";
import * as DatabaseStorage from "../persistence/DatabaseStorage.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as ProjectService from "../project/ProjectService.ts";
import type * as ServerSettings from "../serverSettings.ts";
import * as ChatMerge from "./ChatMerge.ts";
import * as ChatStaging from "./ChatStaging.ts";
import * as OfficialInstall from "./OfficialInstall.ts";
import * as SettingsImport from "./SettingsImport.ts";

export class T3Import extends Context.Service<
  T3Import,
  {
    /** What an official install on this computer has to offer, or null without one. */
    readonly inspect: Effect.Effect<T3ImportInstall | null, T3ImportError>;
    /** Returns once projects and settings moved; chats go on and report through `status`. */
    readonly start: (
      selection: T3ImportSelection,
    ) => Effect.Effect<T3ImportStartResult, T3ImportError>;
    readonly status: Stream.Stream<T3ImportStatus>;
  }
>()("t3/t3Import/T3Import") {}

/** The move's RPC handlers, spread into the websocket handler table. */
export const rpcHandlers = Effect.map(T3Import, (t3Import) => ({
  [T3_IMPORT_WS_METHODS.t3ImportInspect]: () => t3Import.inspect,
  [T3_IMPORT_WS_METHODS.t3ImportStart]: (selection: T3ImportSelection) => t3Import.start(selection),
  [T3_IMPORT_WS_METHODS.t3ImportStatus]: () => t3Import.status,
}));

const decodeOutcome = Schema.decodeEffect(ChatMerge.T3ImportStatusJson);

const ATTACHMENT_COPIES = 8;
const EMPTY_RESULT: T3ImportResult = {
  settings: false,
  savedKeys: 0,
  projects: 0,
  chats: 0,
  busyChats: 0,
  scheduledTasks: 0,
  skippedTasks: 0,
};

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const projects = yield* ProjectService.ProjectService;
  const projectFolders = yield* ManagedProjectFolders.ManagedProjectFolders;
  const random = yield* SecureRandom.SecureRandom;
  const restart = yield* DatabaseStorage.ServerRestart;
  const mergeOnExit = yield* ChatMerge.MergeOnExit;
  const scope = yield* Effect.scope;
  const context = yield* Effect.context<
    | ServerConfig.ServerConfig
    | FileSystem.FileSystem
    | Path.Path
    | ServerSettings.ServerSettingsService
    | ServerSecretStore.ServerSecretStore
    | Layer.Services<typeof ProjectionStore.layer>
  >();

  // The previous run leaves the outcome of the merge it did on its way out.
  const outcomeFile = ChatMerge.outcomePath(path, config.stateDir);
  const outcome = yield* fs
    .readFileString(outcomeFile)
    .pipe(Effect.flatMap(decodeOutcome), Effect.option);
  yield* fs.remove(outcomeFile, { force: true }).pipe(Effect.ignore({ log: true }));
  yield* ChatMerge.removeStaging(config.stateDir).pipe(Effect.ignore({ log: true }));
  const statusRef = yield* SubscriptionRef.make<T3ImportStatus>(
    Option.getOrElse(outcome, () => ({ _tag: "Idle" as const })),
  );

  const readKnownThreads = sql<{ readonly thread_id: string }>`
    SELECT thread_id FROM orchestration_v2_projection_threads
  `.pipe(Effect.map((rows) => new Set(rows.map((row) => row.thread_id))));
  const readNewTasks = (taskIds: ReadonlyArray<string>) =>
    sql<{ readonly task_id: string }>`SELECT task_id FROM scheduled_tasks`.pipe(
      Effect.map((rows) => {
        const known = new Set(rows.map((row) => row.task_id));
        return taskIds.filter((taskId) => !known.has(taskId)).length;
      }),
    );

  const fileSize = (file: string) =>
    fs.stat(file).pipe(
      Effect.map((info) => Number(info.size)),
      Effect.orElseSucceed(() => 0),
    );
  const listAttachments = (
    install: OfficialInstall.OfficialInstall,
    families: ReadonlyArray<OfficialInstall.ChatFamily>,
  ) => {
    const segments = new Set(
      families.flatMap((family) => family.threadIds.map(toSafeThreadAttachmentSegment)),
    );
    return fs.readDirectory(install.paths.attachmentsDir).pipe(
      Effect.orElseSucceed(() => []),
      Effect.map((names) =>
        names.filter((name) =>
          segments.has(parseThreadSegmentFromAttachmentId(path.parse(name).name)),
        ),
      ),
    );
  };

  const inspect = Effect.gen(function* () {
    const install = yield* OfficialInstall.locate();
    if (install === null) return null;
    const contents = yield* OfficialInstall.read(install);
    const known = yield* readKnownThreads;
    const all = yield* OfficialInstall.chatsToMove(contents.families, known, "all");
    const quarter = yield* OfficialInstall.chatsToMove(all, known, "90-days");
    const month = yield* OfficialInstall.chatsToMove(quarter, known, "30-days");
    const attachmentSizes = yield* Effect.forEach(
      yield* listAttachments(install, all),
      (name) => fileSize(path.join(install.paths.attachmentsDir, name)),
      { concurrency: ATTACHMENT_COPIES },
    );
    const share = all.length / Math.max(1, contents.families.length);
    return {
      projects: yield* Effect.forEach(contents.projects, (project) =>
        Effect.gen(function* () {
          const count = (families: ReadonlyArray<OfficialInstall.ChatFamily>) =>
            families.filter((family) => family.projectId === project.projectId).length;
          return {
            projectId: project.projectId,
            title: project.title,
            workspaceRoot: project.workspaceRoot,
            folderExists: yield* fs
              .exists(project.workspaceRoot)
              .pipe(Effect.orElseSucceed(() => false)),
            newChats: { all: count(all), "90-days": count(quarter), "30-days": count(month) },
          };
        }),
      ),
      sizeBytes: attachmentSizes.reduce(
        (total, size) => total + size,
        Math.round(share * (yield* fileSize(install.paths.dbPath))),
      ),
      scheduledTasks: yield* readNewTasks(contents.scheduledTaskIds),
      chatsUnavailable: contents.chatsUnavailable,
      restartsItself: restart !== null,
    } satisfies T3ImportInstall;
  }).pipe(
    Effect.provide(context),
    Effect.tapError((cause) => Effect.logWarning("Reading the official install failed", { cause })),
    Effect.mapError(() => new T3ImportError({ reason: "failed" })),
    Effect.withSpan("T3Import.inspect"),
  );

  const newCommandId = random.uuidV4().pipe(Effect.map((id) => CommandId.make(`t3-import:${id}`)));

  /** The project's id here, adding it when its folder is not a project yet. */
  const moveProject = Effect.fn("T3Import.moveProject")(function* (
    install: OfficialInstall.OfficialInstall,
    project: OfficialInstall.OfficialProject,
  ) {
    const scratchRoot = ManagedProjectFolders.scratchFolderRoot(install.baseDir, path);
    if (
      normalizeProjectPathForComparison(project.workspaceRoot) ===
      normalizeProjectPathForComparison(scratchRoot)
    ) {
      return { id: (yield* projectFolders.ensureScratchProject).projectId, created: false };
    }
    // An id deleted here once cannot be created again.
    const idTaken = Option.isSome(
      yield* projects.getById(project.projectId, { includeDeleted: true }),
    );
    const moved = yield* projects.bootstrap({
      commandId: yield* newCommandId,
      projectId: idTaken ? ProjectId.make(yield* random.uuidV4()) : project.projectId,
      title: project.title,
      workspaceRoot: project.workspaceRoot,
    });
    if (moved.created && Object.keys(project.settings).length > 0) {
      yield* projects
        .update({
          ...project.settings,
          commandId: yield* newCommandId,
          projectId: moved.project.id,
        })
        .pipe(Effect.ignore({ log: true }));
    }
    return { id: moved.project.id, created: moved.created };
  });

  const moveProjects = Effect.fn("T3Import.moveProjects")(function* (
    install: OfficialInstall.OfficialInstall,
    selected: ReadonlyArray<OfficialInstall.OfficialProject>,
  ) {
    const ids = new Map<string, string>();
    let created = 0;
    for (const project of selected) {
      // One project whose folder is gone must not keep the others from moving.
      const moved = yield* moveProject(install, project).pipe(
        Effect.tapError((cause) =>
          Effect.logWarning("Moving a project from the official app failed", {
            projectId: project.projectId,
            cause,
          }),
        ),
        Effect.option,
      );
      if (Option.isNone(moved)) continue;
      ids.set(project.projectId, moved.value.id);
      if (moved.value.created) created += 1;
    }
    return { ids, created };
  });

  const copyAttachments = Effect.fn("T3Import.copyAttachments")(function* (
    install: OfficialInstall.OfficialInstall,
    families: ReadonlyArray<OfficialInstall.ChatFamily>,
  ) {
    yield* Effect.forEach(
      yield* listAttachments(install, families),
      (name) =>
        Effect.gen(function* () {
          const target = path.join(config.attachmentsDir, name);
          if (yield* fs.exists(target)) return;
          yield* fs.copyFile(path.join(install.paths.attachmentsDir, name), target);
        }),
      { concurrency: ATTACHMENT_COPIES, discard: true },
    );
  });

  const moveChats = Effect.fn("T3Import.moveChats")(function* (input: {
    readonly install: OfficialInstall.OfficialInstall;
    readonly families: ReadonlyArray<OfficialInstall.ChatFamily>;
    readonly allFamilies: number;
    readonly projectIds: ReadonlyMap<string, string>;
    readonly tasks: number;
    readonly result: T3ImportResult;
  }) {
    if (mergeOnExit === null) {
      return yield* Effect.die(new Error("This server cannot merge chats when it stops"));
    }
    const { install, families } = input;
    const total = families.length;
    yield* SubscriptionRef.set(statusRef, { _tag: "CopyingChats", copied: 0, total });
    // The staging copy and the merged rows each take about the chosen share of the database.
    const share = total / Math.max(1, input.allFamilies);
    yield* checkReclaimSpace(config.dbPath, share * (yield* fileSize(install.paths.dbPath)));

    const staging = ChatMerge.stagingPath(path, config.stateDir);
    yield* ChatMerge.removeStaging(config.stateDir);
    const staged = yield* ChatStaging.stage({
      sourcePath: install.paths.dbPath,
      stagingPath: staging,
      families,
      renamedProjects: new Map([...input.projectIds].filter(([from, to]) => from !== to)),
      scheduledTasks: input.tasks > 0,
      onCopied: (copied) => SubscriptionRef.set(statusRef, { _tag: "CopyingChats", copied, total }),
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: staging, writerWorker: true })));
    yield* copyAttachments(install, staged.ready);
    const result = {
      ...input.result,
      chats: staged.ready.length,
      busyChats: staged.busyChats,
      skippedTasks: input.tasks,
    };
    if (staged.ready.length === 0 && input.tasks === 0) {
      yield* ChatMerge.removeStaging(config.stateDir);
      yield* SubscriptionRef.set(statusRef, { _tag: "Done", result });
      return;
    }
    yield* SubscriptionRef.set(statusRef, { _tag: "Restarting" });
    yield* Effect.logInfo("Restarting to add chats from the official app");
    yield* Deferred.succeed(mergeOnExit, { result, restart });
  });

  const reportFailure = (cause: unknown) =>
    Effect.logWarning("Moving from the official app failed", { cause }).pipe(
      Effect.andThen(
        SubscriptionRef.set(statusRef, {
          _tag: "Failed",
          reason: Predicate.isTagged(cause, "DatabaseInsufficientSpaceError")
            ? "disk-space"
            : "failed",
        }),
      ),
    );

  const run = Effect.fn("T3Import.run")(function* (selection: T3ImportSelection) {
    const install = yield* OfficialInstall.locate();
    if (install === null) return yield* new T3ImportError({ reason: "not-found" });
    const contents = yield* OfficialInstall.read(install);
    const wanted = new Set(selection.projectIds);
    const moved = yield* moveProjects(
      install,
      contents.projects.filter((project) => wanted.has(project.projectId)),
    );
    const savedKeys =
      selection.settings && selection.savedKeys
        ? yield* SettingsImport.importSecrets(install, moved.ids)
        : 0;
    if (selection.settings || moved.ids.size > 0) {
      yield* SettingsImport.importSettings(install, {
        general: selection.settings,
        movedProjects: moved.ids,
      });
    }
    const result: T3ImportResult = {
      ...EMPTY_RESULT,
      settings: selection.settings,
      savedKeys,
      projects: moved.created,
    };

    const families =
      selection.chats === null
        ? []
        : (yield* OfficialInstall.chatsToMove(
            contents.families,
            yield* readKnownThreads,
            selection.chats,
          )).filter((family) => moved.ids.has(family.projectId));
    const tasks = selection.scheduledTasks ? yield* readNewTasks(contents.scheduledTaskIds) : 0;
    if (families.length === 0 && tasks === 0) {
      yield* SubscriptionRef.set(statusRef, { _tag: "Done", result });
    } else {
      yield* moveChats({
        install,
        families,
        allFamilies: contents.families.length,
        projectIds: moved.ids,
        tasks,
        result,
      }).pipe(
        Effect.catch(reportFailure),
        Effect.catchDefect(reportFailure),
        Effect.provide(context),
        Effect.forkIn(scope),
      );
    }
    return {
      clientSettings: selection.settings ? yield* SettingsImport.readClientSettings(install) : null,
    };
  });

  const start: T3Import["Service"]["start"] = Effect.fn("T3Import.start")(
    function* (selection) {
      const started = yield* SubscriptionRef.modify(statusRef, (status) =>
        status._tag === "Idle" || status._tag === "Done" || status._tag === "Failed"
          ? [true, { _tag: "Preparing" } satisfies T3ImportStatus]
          : [false, status],
      );
      if (!started) return yield* new T3ImportError({ reason: "already-running" });
      return yield* run(selection).pipe(
        Effect.tapError(reportFailure),
        Effect.mapError((cause) =>
          cause._tag === "T3ImportError" ? cause : new T3ImportError({ reason: "failed" }),
        ),
      );
    },
    Effect.provide(context),
    // Half of the settings without the rest would be hard to notice.
    Effect.uninterruptible,
  );

  return T3Import.of({ inspect, start, status: SubscriptionRef.changes(statusRef) });
});

export const layer = Layer.effect(T3Import, make);
