/**
 * The screen that moves an official T3 Code install over: pick what to bring, watch it move, see
 * what arrived. First start and Settings share it.
 *
 * @author Braydon (Rainnny)
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  T3ImportChatRange,
  type T3ImportFailure,
  type T3ImportInstall,
  type T3ImportResult,
  type T3ImportStatus,
} from "@t3tools/contracts/t3Import";
import * as Schema from "effect/Schema";
import { msg, part, plural, T, useGT, useMessages, Var } from "gt-react";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { isElectron } from "../../env";
import { formatBytes } from "../../lib/formatBytes";
import { cn } from "../../lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { useEnvironmentQuery } from "../../state/query";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { applyOfficialLook } from "./applyLook";
import { OFFICIAL_APP_NAME } from "./officialApp";
import {
  countChats,
  defaultChoices,
  movableProjects,
  type T3ImportChoices,
  toSelection,
} from "./t3Import.logic";

const isChatRange = Schema.is(T3ImportChatRange);

export function T3ImportPage({
  environmentId,
  firstStart,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly firstStart: boolean;
  readonly onClose: () => void;
}) {
  const install = useEnvironmentQuery(
    serverEnvironment.t3ImportInstall({ environmentId, input: {} }),
  );
  const status = useEnvironmentQuery(
    serverEnvironment.t3ImportStatus({ environmentId, input: {} }),
  );
  const start = useAtomCommand(serverEnvironment.startT3Import, { reportFailure: false });
  const isPrimary = usePrimaryEnvironmentId() === environmentId;
  // The server keeps the last outcome. The first start may still have to show it after a reload,
  // while Settings opens for the next move.
  const [choosing, setChoosing] = useState(!firstStart);
  const chooseAgain = () => {
    install.refresh();
    setChoosing(true);
  };
  const move = async (from: T3ImportInstall, choices: T3ImportChoices) => {
    const selection = toSelection(from, choices);
    if (selection === null) return;
    const started = await start({ environmentId, input: selection });
    setChoosing(false);
    // Another computer's look belongs to the client on that computer.
    if (started._tag !== "Success" || started.value.clientSettings === null || !isPrimary) return;
    await applyOfficialLook(started.value.clientSettings).catch(() => undefined);
  };

  const current = status.data;
  const isMoving =
    current !== null &&
    (current._tag === "Preparing" ||
      current._tag === "CopyingChats" ||
      current._tag === "Restarting");
  if (isMoving && choosing) setChoosing(false);
  if (!choosing && current !== null && current._tag !== "Idle") {
    if (current._tag === "Done") {
      return (
        <ResultView
          result={current.result}
          firstStart={firstStart}
          onAgain={chooseAgain}
          onClose={onClose}
        />
      );
    }
    if (current._tag === "Failed") {
      return <FailureView reason={current.reason} onAgain={chooseAgain} onClose={onClose} />;
    }
    return <ProgressView status={current} restartsItself={install.data?.restartsItself ?? true} />;
  }
  if (install.data !== null && !install.isPending) {
    return (
      <ChoicesView
        install={install.data}
        firstStart={firstStart}
        onMove={(choices) => void move(install.data!, choices)}
        onClose={onClose}
      />
    );
  }
  if (install.isSuccess && !install.isPending) return <NotFoundView onClose={onClose} />;
  if (install.error !== null) {
    return <FailureView reason="failed" onAgain={install.refresh} onClose={onClose} />;
  }
  return (
    <Frame title={<LookingTitle />}>
      <Spinner className="mt-6 size-4" />
    </Frame>
  );
}

function LookingTitle() {
  return (
    <T>
      Looking for <Var>{OFFICIAL_APP_NAME}</Var>…
    </T>
  );
}

/** The Welcome page's shape: a bright first sentence, a muted second one, and rows below. */
function Frame({
  title,
  detail,
  children,
}: {
  readonly title: ReactNode;
  readonly detail?: ReactNode;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  return (
    <SidebarInset
      {...workspaceAreaProps("home", 1, gt`Move your setup`)}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        {/* The desktop window only moves where CSS opts in, so keep a titlebar strip. */}
        {isElectron ? <WorkspacePageHeader electron /> : null}
        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
          <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col px-6 pt-12 pb-8 sm:pt-20">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              {title}{" "}
              {detail === undefined ? null : (
                <span className="text-muted-foreground">{detail}</span>
              )}
            </h1>
            {children}
          </div>
        </div>
      </div>
    </SidebarInset>
  );
}

function Actions({ note, children }: { readonly note?: ReactNode; readonly children: ReactNode }) {
  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <p className="min-w-0 flex-1 basis-64 text-xs leading-relaxed text-muted-foreground">
        {note}
      </p>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}

/** One thing to move: its tick box, and what sits at the end of the row. */
function ChoiceRow({
  label,
  detail,
  checked,
  indeterminate = false,
  disabled = false,
  trailing,
  children,
  onCheckedChange,
}: {
  readonly label: string;
  readonly detail?: ReactNode;
  readonly checked: boolean;
  readonly indeterminate?: boolean;
  readonly disabled?: boolean;
  readonly trailing?: ReactNode;
  readonly children?: ReactNode;
  readonly onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="border-b border-border/60 py-3">
      <div className="flex min-h-8 items-center gap-3">
        <label
          className={cn(
            "flex min-w-0 flex-1 items-center gap-3",
            disabled ? "text-muted-foreground" : "cursor-pointer text-foreground",
          )}
        >
          <Checkbox
            checked={checked}
            indeterminate={indeterminate}
            disabled={disabled}
            onCheckedChange={(value) => onCheckedChange(value === true)}
          />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{label}</span>
            {detail === undefined ? null : (
              <span className="block text-xs text-muted-foreground">{detail}</span>
            )}
          </span>
        </label>
        {trailing}
      </div>
      {children}
    </div>
  );
}

function ChoicesView({
  install,
  firstStart,
  onMove,
  onClose,
}: {
  readonly install: T3ImportInstall;
  readonly firstStart: boolean;
  readonly onMove: (choices: T3ImportChoices) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const rangeLabelId = useId();
  const [choices, setChoices] = useState(() => defaultChoices(install));
  const [showProjects, setShowProjects] = useState(false);
  const change = (next: Partial<T3ImportChoices>) => setChoices({ ...choices, ...next });
  const movable = movableProjects(install);
  const picked = choices.projectIds.size;
  const everyChat = countChats(install, { ...choices, range: "all" });
  const chats = countChats(install, choices);
  const chatsMove = install.chatsUnavailable === null;
  const selection = toSelection(install, choices);
  const restarts = selection !== null && (selection.chats !== null || selection.scheduledTasks);

  return (
    <Frame
      title={firstStart ? <T>Welcome to T3 Code.</T> : <T>Move your setup.</T>}
      detail={
        <T>
          <Var>{OFFICIAL_APP_NAME}</Var> found on this computer.
        </T>
      }
    >
      <p className="mt-3 text-sm text-muted-foreground">
        <T>
          Pick what to bring over. <Var>{OFFICIAL_APP_NAME}</Var> keeps its own copy, and anything
          already here stays as it is.
        </T>
      </p>
      <div className="mt-6 border-t border-border/60">
        <ChoiceRow
          label={gt`Settings, shortcuts and themes`}
          checked={choices.settings}
          onCheckedChange={(settings) => change({ settings })}
        />
        <ChoiceRow
          label={gt`Saved keys`}
          detail={
            choices.settings ? gt`Agent and MCP server keys` : gt`These move with your settings`
          }
          checked={choices.settings && choices.savedKeys}
          disabled={!choices.settings}
          onCheckedChange={(savedKeys) => change({ savedKeys })}
        />
        <ChoiceRow
          label={gt`Projects`}
          checked={picked > 0}
          indeterminate={picked > 0 && picked < movable.length}
          disabled={movable.length === 0}
          onCheckedChange={(checked) =>
            change({
              projectIds: new Set(checked ? movable.map((project) => project.projectId) : []),
            })
          }
          trailing={
            install.projects.length === 0 ? null : (
              <Button
                variant="ghost-muted"
                size="xs"
                aria-expanded={showProjects}
                aria-label={gt`Choose projects`}
                onClick={() => setShowProjects(!showProjects)}
              >
                <span className="tabular-nums">
                  {gt`${{ selected: picked }} of ${{ total: install.projects.length }}`}
                </span>
                <ChevronDownIcon className={cn("size-3.5", showProjects && "rotate-180")} />
              </Button>
            )
          }
        >
          {showProjects ? (
            <ScrollArea scrollFade className="mt-2 h-auto max-h-72">
              <div className="space-y-0.5 pr-3 pl-5">
                {install.projects.map((project) => (
                  <ProjectRow
                    key={project.projectId}
                    title={project.title}
                    path={project.workspaceRoot}
                    folderExists={project.folderExists}
                    chats={chatsMove && choices.chats ? project.newChats[choices.range] : null}
                    checked={choices.projectIds.has(project.projectId)}
                    onCheckedChange={(checked) => {
                      const projectIds = new Set(choices.projectIds);
                      if (checked) projectIds.add(project.projectId);
                      else projectIds.delete(project.projectId);
                      change({ projectIds });
                    }}
                  />
                ))}
              </div>
            </ScrollArea>
          ) : null}
        </ChoiceRow>
        <ChoiceRow
          label={gt`Chats and attachments`}
          detail={
            <ChatsDetail install={install} chats={chats} everyChat={everyChat} picked={picked} />
          }
          checked={chatsMove && choices.chats && everyChat > 0}
          disabled={!chatsMove || everyChat === 0}
          onCheckedChange={(checked) => change({ chats: checked })}
          trailing={
            chatsMove && choices.chats && everyChat > 0 ? (
              <>
                <span id={rangeLabelId} className="sr-only">
                  <T>Which chats</T>
                </span>
                <ToggleGroup
                  aria-labelledby={rangeLabelId}
                  value={[choices.range]}
                  onValueChange={([range]) => {
                    if (isChatRange(range)) change({ range });
                  }}
                >
                  <Toggle value="all">
                    <T context="chats from any time">All</T>
                  </Toggle>
                  <Toggle value="90-days">
                    <T>90 days</T>
                  </Toggle>
                  <Toggle value="30-days">
                    <T>30 days</T>
                  </Toggle>
                </ToggleGroup>
              </>
            ) : null
          }
        />
        {install.scheduledTasks > 0 ? (
          <ChoiceRow
            label={gt`Scheduled tasks`}
            detail={gt`They arrive paused, so they don't run in both apps`}
            checked={chatsMove && choices.scheduledTasks}
            disabled={!chatsMove}
            onCheckedChange={(scheduledTasks) => change({ scheduledTasks })}
            trailing={
              <span className="px-2 text-xs text-muted-foreground tabular-nums">
                {install.scheduledTasks}
              </span>
            }
          />
        ) : null}
      </div>
      <Actions
        note={
          restarts ? (
            install.restartsItself ? (
              <T>T3 Code restarts once the chats are copied. Agents running here stop then.</T>
            ) : (
              <T>T3 Code stops once the chats are copied. Start it again to finish.</T>
            )
          ) : null
        }
      >
        <Button variant="ghost" onClick={onClose}>
          {firstStart ? <T>Start fresh</T> : <T>Cancel</T>}
        </Button>
        <Button disabled={selection === null} onClick={() => onMove(choices)}>
          <T>Move over</T>
        </Button>
      </Actions>
    </Frame>
  );
}

function ChatsDetail({
  install,
  chats,
  everyChat,
  picked,
}: {
  readonly install: T3ImportInstall;
  readonly chats: number;
  readonly everyChat: number;
  readonly picked: number;
}) {
  const gt = useGT();
  switch (install.chatsUnavailable) {
    case "newer":
      return gt`Your ${{ app: OFFICIAL_APP_NAME }} is newer than this app. Update this app, then move the chats.`;
    case "older":
      return gt`Update ${{ app: OFFICIAL_APP_NAME }} and open it once, then move the chats.`;
    case null:
      if (picked === 0) return gt`These move with their projects`;
      if (everyChat === 0) return gt`Nothing new to move`;
      return gt`${plural(
        { count: chats },
        {
          one: part`${{ count: chats }} chat, up to ${{ size: formatBytes(install.sizeBytes) }}`,
          other: part`${{ count: chats }} chats, up to ${{ size: formatBytes(install.sizeBytes) }}`,
        },
      )}`;
  }
}

function ProjectRow({
  title,
  path,
  folderExists,
  chats,
  checked,
  onCheckedChange,
}: {
  readonly title: string;
  readonly path: string;
  readonly folderExists: boolean;
  // Null while chats stay behind.
  readonly chats: number | null;
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
}) {
  const gt = useGT();
  return (
    <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-muted/40 has-disabled:cursor-default">
      <Checkbox
        checked={checked}
        disabled={!folderExists}
        onCheckedChange={(value) => onCheckedChange(value === true)}
      />
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="shrink-0 text-sm">{title}</span>
        <span className="truncate font-mono text-2xs text-muted-foreground">{path}</span>
      </span>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        {!folderExists
          ? gt`Folder not found`
          : chats === null
            ? null
            : gt`${plural(
                { count: chats },
                {
                  one: part`${{ count: chats }} chat`,
                  other: part`${{ count: chats }} chats`,
                },
              )}`}
      </span>
    </label>
  );
}

function ProgressView({
  status,
  restartsItself,
}: {
  readonly status: Extract<T3ImportStatus, { _tag: "Preparing" | "CopyingChats" | "Restarting" }>;
  readonly restartsItself: boolean;
}) {
  const gt = useGT();
  if (status._tag === "Restarting" && !restartsItself) {
    return (
      <Frame title={<T>Almost done.</T>} detail={<T>Start T3 Code again to finish.</T>}>
        <p className="mt-3 text-sm text-muted-foreground">
          <T>
            Your chats are being added while T3 Code is stopped. This can take a few minutes. Wait
            for the server to exit, then start it again.
          </T>
        </p>
      </Frame>
    );
  }
  return (
    <Frame
      title={<T>Moving over.</T>}
      detail={
        status._tag === "Preparing" ? (
          <T>Settings and projects first.</T>
        ) : status._tag === "CopyingChats" ? (
          <T>Copying your chats.</T>
        ) : (
          <T>Adding your chats.</T>
        )
      }
    >
      <div role="status" className="mt-6">
        {status._tag === "CopyingChats" ? (
          <>
            <progress
              aria-label={gt`Chats copied`}
              className="block h-1.5 w-full appearance-none overflow-hidden rounded-full bg-muted forced-colors:border [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-primary forced-colors:[&::-moz-progress-bar]:bg-[Highlight] [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary forced-colors:[&::-webkit-progress-value]:bg-[Highlight]"
              max={status.total}
              value={status.copied}
            />
            <p className="mt-2 text-sm text-muted-foreground tabular-nums">
              {gt`${{ copied: status.copied }} of ${{ total: status.total }}`}
            </p>
          </>
        ) : (
          <Spinner className="size-4" />
        )}
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        {status._tag === "Restarting" ? (
          <T>T3 Code is restarting. This usually takes about a minute, longer with many chats.</T>
        ) : status._tag === "CopyingChats" ? (
          <T>T3 Code restarts by itself when this is done.</T>
        ) : null}
      </p>
    </Frame>
  );
}

function ResultView({
  result,
  firstStart,
  onAgain,
  onClose,
}: {
  readonly result: T3ImportResult;
  readonly firstStart: boolean;
  readonly onAgain: () => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const moved = [
    result.settings ? gt`Settings, shortcuts and themes` : null,
    result.savedKeys > 0
      ? gt`${plural(
          { count: result.savedKeys },
          {
            one: part`${{ count: result.savedKeys }} saved key`,
            other: part`${{ count: result.savedKeys }} saved keys`,
          },
        )}`
      : null,
    result.projects > 0
      ? gt`${plural(
          { count: result.projects },
          {
            one: part`${{ count: result.projects }} project`,
            other: part`${{ count: result.projects }} projects`,
          },
        )}`
      : null,
    result.chats > 0
      ? gt`${plural(
          { count: result.chats },
          {
            one: part`${{ count: result.chats }} chat`,
            other: part`${{ count: result.chats }} chats`,
          },
        )}`
      : null,
    result.scheduledTasks > 0
      ? gt`${plural(
          { count: result.scheduledTasks },
          {
            one: part`${{ count: result.scheduledTasks }} scheduled task, paused`,
            other: part`${{ count: result.scheduledTasks }} scheduled tasks, paused`,
          },
        )}`
      : null,
  ].filter((line) => line !== null);
  const leftBehind = [
    result.busyChats > 0
      ? gt`${plural(
          { count: result.busyChats },
          {
            one: part`${{ count: result.busyChats }} chat still had an agent running in ${{ app: OFFICIAL_APP_NAME }}. Move again once it stops.`,
            other: part`${{ count: result.busyChats }} chats still had agents running in ${{ app: OFFICIAL_APP_NAME }}. Move again once they stop.`,
          },
        )}`
      : null,
    result.skippedTasks > 0
      ? gt`${plural(
          { count: result.skippedTasks },
          {
            one: part`${{ count: result.skippedTasks }} scheduled task stayed because its project or chat did.`,
            other: part`${{ count: result.skippedTasks }} scheduled tasks stayed because their project or chat did.`,
          },
        )}`
      : null,
  ].filter((line) => line !== null);
  return (
    <Frame
      title={moved.length > 0 ? <T>All moved.</T> : <T>Nothing new to move.</T>}
      detail={moved.length > 0 ? undefined : <T>You already have it all.</T>}
    >
      {moved.length > 0 ? (
        <ul className="mt-6 border-t border-border/60">
          {moved.map((line) => (
            <li
              key={line}
              className="flex items-center gap-3 border-b border-border/60 py-3 text-sm text-foreground"
            >
              <CheckIcon className="size-4 shrink-0 text-success-foreground" />
              {line}
            </li>
          ))}
        </ul>
      ) : null}
      {leftBehind.map((line) => (
        <p key={line} className="mt-4 text-sm text-muted-foreground">
          {line}
        </p>
      ))}
      <p className="mt-4 text-sm text-muted-foreground">
        <T>
          Your account sign-in, paired phones and connected computers don't move. Set those up again
          when you need them.
        </T>
      </p>
      {result.chats > 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          <T>
            Keep the <Var>{OFFICIAL_APP_NAME}</Var> data folder: moved chats still use the worktrees
            inside it.
          </T>
        </p>
      ) : null}
      <Actions>
        <Button variant="ghost" onClick={onAgain}>
          <T>Move more</T>
        </Button>
        <Button onClick={onClose}>
          {firstStart ? (
            <T context="verb, goes to the next step">Continue</T>
          ) : (
            <T context="verb, closes the page">Done</T>
          )}
        </Button>
      </Actions>
    </Frame>
  );
}

const FAILURES: Record<T3ImportFailure, string> = {
  "disk-space": msg(
    "There isn't enough free disk space for the chats. Free some up and try again.",
  ),
  "in-use": msg("Another copy of this app is using the database. Close it and try again."),
  failed: msg("Something went wrong while moving. Try again, or move less at once."),
};

function FailureView({
  reason,
  onAgain,
  onClose,
}: {
  readonly reason: T3ImportFailure;
  readonly onAgain: () => void;
  readonly onClose: () => void;
}) {
  const m = useMessages();
  return (
    <Frame title={<T>Couldn't finish the move.</T>}>
      <p role="alert" className="mt-3 text-sm text-muted-foreground">
        {m(FAILURES[reason])}{" "}
        <T>
          Nothing in <Var>{OFFICIAL_APP_NAME}</Var> changed.
        </T>
      </p>
      <Actions>
        <Button variant="ghost" onClick={onClose}>
          <T>Skip</T>
        </Button>
        <Button onClick={onAgain}>
          <T>Try again</T>
        </Button>
      </Actions>
    </Frame>
  );
}

function NotFoundView({ onClose }: { readonly onClose: () => void }) {
  return (
    <Frame
      title={
        <T>
          No <Var>{OFFICIAL_APP_NAME}</Var> found.
        </T>
      }
    >
      <p className="mt-3 text-sm text-muted-foreground">
        <T>It has to be installed on this computer, for the same user, and opened at least once.</T>
      </p>
      <Actions>
        <Button onClick={onClose}>
          <T context="verb, leaves without importing">Back</T>
        </Button>
      </Actions>
    </Frame>
  );
}
