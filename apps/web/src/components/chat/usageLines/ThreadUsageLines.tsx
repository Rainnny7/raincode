/**
 * Usage limits in the thread details panel: one line per provider, which opens a row per limit.
 *
 * @author Braydon (Rainnny)
 */
import { useAtomValue } from "@effect/atom-react";
import { resolveProvidersForCwd } from "@t3tools/client-runtime/providerSkills";
import { AuthProvidersManageScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ServerProviderUsageLimits } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { formatDuration, limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT, useMessages } from "gt-react";
import { type ReactElement, type ReactNode, type RefObject, useRef, useState } from "react";

import { useLocalStorage } from "../../../hooks/useLocalStorage";
import { useNowMinute } from "../../../hooks/useNowMinute";
import { useClientSettings } from "../../../hooks/useSettings";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../../state/server";
import { useEnvironmentScope } from "../../../state/session";
import { providerClients } from "../../settings/providerDriverMeta";
import { Button } from "../../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../ui/collapsible";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";
import { LimitMeter, LimitValue } from "../../usage/LimitMeter";
import { type LimitReading, limitReading } from "../../usage/limitReading";
import { UsageAccessDialog } from "../../usage/UsageAccessDialog";
import { AccountChip } from "../../usage/UsageLimitsPooled";
import { ProviderInstanceIcon } from "../ProviderInstanceIcon";
import { ThreadDetailsSection } from "../ThreadDetailsSection";
import { openUsageLimits, type ThreadDetailsUsageInput } from "../ThreadDetailsUsage";
import { LimitDetails, useDescribeLimit } from "./LimitDetails";
import { headlineLimit, resolveUsageLines, type UsageLine } from "./usageLines.logic";

// Older versions stored the collapsed groups as an array. It says nothing about these lines.
const SavedLines = Schema.Union([
  Schema.Array(Schema.String),
  Schema.Record(Schema.String, Schema.Boolean),
]);
const isSavedRecord = Schema.is(Schema.Record(Schema.String, Schema.Boolean));

const ROW_CLASS =
  "col-span-full grid grid-cols-subgrid items-center rounded-lg px-2.5 text-start text-xs outline-none hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:bg-black/[0.06] data-popup-open:bg-black/[0.035] pointer-coarse:min-h-8 dark:hover:bg-white/[0.08] dark:active:bg-white/[0.12] dark:data-popup-open:bg-white/[0.08]";

const driverLabel = (driver: ServerProvider["driver"]) =>
  providerClients.get(driver)?.label ?? String(driver);
const lineLabel = (line: UsageLine) => line.accountLabel ?? line.name ?? driverLabel(line.driver);

/** Every signed-in provider's limits, with the chat's own provider first. */
export function ThreadUsageLines({
  environmentId,
  providerInstanceId,
  model,
  sources,
  cwd,
}: Omit<ThreadDetailsUsageInput, "contextWindow"> & {
  readonly environmentId: EnvironmentId;
  readonly cwd: string | null;
}) {
  const gt = useGT();
  const providers = resolveProvidersForCwd(
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS,
    cwd,
  );
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const anchor = useRef<HTMLDivElement>(null);
  const [saved, setSaved] = useLocalStorage(
    `t3code:thread-details:collapsed-limits:${JSON.stringify([environmentId, providerInstanceId])}`,
    {},
    SavedLines,
  );
  const collapsed = isSavedRecord(saved) ? saved : {};
  const { provider, unavailable, lines } = resolveUsageLines(
    providerInstanceId,
    model,
    providers,
    sources,
    now,
  );
  const missing =
    provider && unavailable && (unavailable.needsUsageAccess || !lines.some((line) => line.own))
      ? { provider, limits: unavailable }
      : null;
  if (!missing && lines.length === 0) return null;

  return (
    <ThreadDetailsSection
      headingId="thread-details-usage-heading"
      title={gt`Usage limits`}
      showHeading={false}
      data-thread-details-compact-rows
    >
      {/* A subgrid row's side padding comes out of the first and last columns, so they include it. */}
      <div
        ref={anchor}
        className="grid grid-cols-[1.625rem_4.125rem_minmax(1.5rem,1fr)_minmax(2.875rem,auto)_minmax(3.25rem,auto)] gap-x-2 text-xs"
      >
        {missing ? (
          <MissingLimitsRow {...missing} environmentId={environmentId} anchor={anchor} />
        ) : null}
        {lines.map((line) => {
          const label = lineLabel(line);
          return (
            <UsageLineRow
              key={line.key}
              line={line}
              label={label}
              limits={line.windows.map(({ key, window }) => ({
                key,
                reading: limitReading(window, now, showUsed, { perAccount: true }),
              }))}
              model={line.own ? model : null}
              // One provider needs no name, so the line says which limit it shows.
              namesLimit={line.own && lines.length === 1 && !missing}
              ambiguous={lines.some((other) => other !== line && lineLabel(other) === label)}
              open={collapsed[line.key] === false}
              onOpenChange={(open) =>
                setSaved((current) => ({
                  ...(isSavedRecord(current) ? current : {}),
                  [line.key]: !open,
                }))
              }
              now={now}
              showUsed={showUsed}
              anchor={anchor}
            />
          );
        })}
      </div>
    </ThreadDetailsSection>
  );
}

function UsageLineRow({
  line,
  label,
  limits,
  model,
  namesLimit,
  ambiguous,
  open,
  onOpenChange,
  now,
  showUsed,
  anchor,
}: {
  readonly line: UsageLine;
  readonly label: string;
  readonly limits: ReadonlyArray<{ readonly key: string; readonly reading: LimitReading }>;
  readonly model: string | null;
  readonly namesLimit: boolean;
  /** Another line has the same name, so this one shows its login too. */
  readonly ambiguous: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly now: number;
  readonly showUsed: boolean;
  readonly anchor: RefObject<HTMLDivElement | null>;
}) {
  const describe = useDescribeLimit(now);
  const headline = headlineLimit(limits, model);
  if (!headline) return null;
  const descriptions = limits.map(({ key, reading }) => ({ key, ...describe(reading) }));
  const { reading } = headline;
  const login = line.account?.displayName ? null : line.account?.email;
  const owner = line.accountLabel
    ? `${line.name ?? driverLabel(line.driver)} · ${line.accountLabel}`
    : label;
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className="col-span-full grid grid-cols-subgrid"
    >
      <LimitTooltip
        anchor={anchor}
        trigger={
          <CollapsibleTrigger
            className={`${ROW_CLASS} min-h-6.5`}
            // A description is only read on focus, so NVDA browse mode would skip these details.
            aria-label={[owner, ...descriptions.map(({ spoken }) => spoken)].join(". ")}
          />
        }
        content={
          <div className="flex flex-col gap-1.5">
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              {login ? <AccountChip email={login} /> : null}
              {owner}
            </span>
            {descriptions.map((description) => (
              <LimitDetails key={description.key} description={description} />
            ))}
          </div>
        }
      >
        <ProviderInstanceIcon
          driverKind={line.driver}
          displayName={label}
          className="size-4"
          iconClassName="size-4"
        />
        <span className="flex min-w-0 items-center gap-1">
          <span className="truncate">{namesLimit ? reading.window.label : label}</span>
          {ambiguous && login ? <AccountChip email={login} /> : null}
        </span>
        <span className="grid gap-0.5">
          {limits.map((limit) => (
            <LimitMeter key={limit.key} reading={limit.reading} />
          ))}
        </span>
        <LimitValue reading={reading} />
        <ResetsIn reading={reading} />
      </LimitTooltip>
      <CollapsiblePanel className="col-span-full grid grid-cols-subgrid">
        {limits.map((limit) => (
          <LimitRow
            key={limit.key}
            reading={limit.reading}
            owner={owner}
            now={now}
            showUsed={showUsed}
            anchor={anchor}
          />
        ))}
      </CollapsiblePanel>
    </Collapsible>
  );
}

function LimitRow({
  reading,
  owner,
  now,
  showUsed,
  anchor,
}: {
  readonly reading: LimitReading;
  readonly owner: string;
  readonly now: number;
  readonly showUsed: boolean;
  readonly anchor: RefObject<HTMLDivElement | null>;
}) {
  const gt = useGT();
  const description = useDescribeLimit(now)(reading);
  const { pool } = reading;
  return (
    <LimitTooltip
      anchor={anchor}
      trigger={
        <Link
          to="/usage"
          onClick={openUsageLimits}
          aria-label={`${owner}. ${description.spoken}`}
          className={`${ROW_CLASS} min-h-5.5`}
        />
      }
      content={
        <div className="flex flex-col gap-0.5">
          <LimitDetails description={description} />
          <span className="text-muted-foreground">{gt`Open usage`}</span>
        </div>
      }
    >
      <span className="col-start-2 truncate text-muted-foreground">{reading.window.label}</span>
      <span className="flex gap-0.75 *:flex-1">
        {pool && pool.members.length > 1 ? (
          pool.members.map((member) => (
            <LimitMeter
              key={member.account.key}
              reading={limitReading(member.window, now, showUsed)}
            />
          ))
        ) : (
          <LimitMeter reading={reading} />
        )}
      </span>
      <LimitValue reading={reading} />
      <ResetsIn reading={reading} />
    </LimitTooltip>
  );
}

function ResetsIn({ reading: { reset } }: { readonly reading: LimitReading }) {
  const gt = useGT();
  const m = useMessages();
  return (
    <span className="text-end whitespace-nowrap text-muted-foreground tabular-nums">
      {reset === null
        ? null
        : reset.remainingMs > 0
          ? formatDuration(reset.remainingMs, m)
          : gt({ context: "a usage limit is resetting" })`now`}
    </span>
  );
}

/** The chat's own provider has no limits to show: offer to set them up, or say why. */
function MissingLimitsRow({
  provider,
  limits,
  environmentId,
  anchor,
}: {
  readonly provider: ServerProvider;
  readonly limits: ServerProviderUsageLimits;
  readonly environmentId: EnvironmentId;
  readonly anchor: RefObject<HTMLDivElement | null>;
}) {
  const gt = useGT();
  const m = useMessages();
  const [open, setOpen] = useState(false);
  const canAnswer = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const label = provider.displayName?.trim() || driverLabel(provider.driver);
  const notice = limitsNotice(limits, m);
  const name = (
    <>
      <ProviderInstanceIcon
        driverKind={provider.driver}
        displayName={label}
        className="size-4"
        iconClassName="size-4"
      />
      <span className="col-span-2 truncate">{label}</span>
    </>
  );
  if (!limits.needsUsageAccess || !canAnswer) {
    const status = gt`Unavailable`;
    return (
      <LimitTooltip
        anchor={anchor}
        trigger={
          <Link
            to="/usage"
            onClick={openUsageLimits}
            aria-label={[label, status, notice].join(". ")}
            className={`${ROW_CLASS} min-h-6.5`}
          />
        }
        content={
          <div className="flex flex-col gap-0.5">
            <span className="text-foreground">{notice}</span>
            <span className="text-muted-foreground">{gt`Open usage`}</span>
          </div>
        }
      >
        {name}
        <span className="col-span-2 text-end text-muted-foreground">{status}</span>
      </LimitTooltip>
    );
  }
  return (
    <>
      <div className="col-span-full grid min-h-6.5 grid-cols-subgrid items-center px-2.5">
        {name}
        <span className="col-span-2 text-end">
          <Button size="micro" variant="outline" onClick={() => setOpen(true)}>
            {gt({ context: "allow reading an agent's usage limits" })`Set up`}
          </Button>
        </span>
      </div>
      {open ? (
        <UsageAccessDialog
          prompts={[
            {
              environmentId,
              environmentLabel: "",
              instanceId: provider.instanceId,
              driver: provider.driver,
            },
          ]}
          onOpenChange={setOpen}
        />
      ) : null}
    </>
  );
}

function LimitTooltip({
  anchor,
  trigger,
  content,
  children,
}: {
  readonly anchor: RefObject<HTMLDivElement | null>;
  readonly trigger: ReactElement;
  readonly content: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={trigger}>{children}</TooltipTrigger>
      {/* Rows sit 8px inside the card; clear its edge instead of overlapping it. */}
      <TooltipPopup anchor={anchor} side="left" sideOffset={16}>
        {content}
      </TooltipPopup>
    </Tooltip>
  );
}
