/**
 * The Usage page's limits as one dense table: a row per limit, grouped by provider.
 *
 * @author Braydon (Rainnny)
 */
import type { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import {
  CHATGPT_USAGE_URL,
  collectHttpQuotaSources,
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  type LimitPace,
  type LimitPool,
} from "@t3tools/shared/usageLimits";
import {
  collectExternalUsageLinks,
  collectLimitNotices,
  cursorUsageWindowDetails,
  formatDuration,
} from "@t3tools/shared/usageLimitsCopy";
import { msg, T, useGT, useMessages } from "gt-react";
import { GaugeIcon } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { useClientSettings, usePrimarySettings } from "../../../hooks/useSettings";
import { formatUpcomingTimestamp } from "../../../timestampFormat";
import { ProviderInstanceIcon } from "../../chat/ProviderInstanceIcon";
import { OpenAI } from "../../Icons";
import { providerClients } from "../../settings/providerDriverMeta";
import { Popover, PopoverCreateHandle } from "../../ui/popover";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { LimitMeter, LimitValue } from "../LimitMeter";
import { type LimitReading, limitReading } from "../limitReading";
import { PaceIcon } from "../UsageLimits";
import {
  ExternalUsageInfo,
  ExternalUsageMessage,
  LimitNotices,
  ManageUsageButton,
} from "../UsageLimitsPooled";
import { AccountPopover, type AccountPayload, AccountPopoverContext } from "./AccountPopover";
import { AccountReadings, creditAccounts, PoolMeters } from "./PoolAccounts";

type ExternalUsageLink = ReturnType<typeof collectExternalUsageLinks>[number];

const PACE_WORD = {
  ahead: msg({ context: "usage is ahead of an even pace" })`Ahead`,
  on: msg("On pace"),
  under: msg({ context: "usage is under an even pace" })`Under`,
} satisfies Record<LimitPace, unknown>;

// Columns a narrow page drops. Their details stay in the bar's popover.
const WIDE_CELL = "hidden @min-[35rem]/limits:table-cell";
// Cells align to the first line, so a row that wraps keeps its bar, numbers and icon level.
const CELL = "py-1.25 pe-3 align-top leading-4 last:pe-0 pointer-coarse:py-2";
const HEAD = "pe-3 pb-1 text-start text-2xs font-normal whitespace-nowrap last:pe-0";

/** Every provider's limits on the selected environments. */
export function UsageLimitsTable({
  presentations,
  now,
}: {
  readonly presentations: Parameters<typeof collectLimitAccounts>[0];
  readonly now: number;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const gt = useGT();
  const m = useMessages();
  const [popover] = useState(() => PopoverCreateHandle<AccountPayload>());
  const popoverActions = useRef<PopoverPrimitive.Root.Actions | null>(null);
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  const quotaSources = collectHttpQuotaSources(presentations);
  const notices = collectLimitNotices(presentations, m);
  const links = collectExternalUsageLinks(presentations, m);
  const unplacedLinks = links.filter((link) => !pools.some((pool) => pool.driver === link.driver));

  if (pools.length + quotaSources.length + notices.length + links.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        <T>No provider on the selected environments reports subscription limits.</T>
      </p>
    );
  }
  return (
    <div className="@container/limits flex flex-col gap-6">
      {pools.length + quotaSources.length + unplacedLinks.length > 0 ? (
        <AccountPopoverContext value={popover}>
          <table className="w-full border-collapse text-xs text-foreground">
            <thead className="text-muted-foreground">
              <tr>
                <th scope="col" className={HEAD}>
                  <span className="sr-only @min-[35rem]/limits:not-sr-only">{gt`Provider`}</span>
                </th>
                <th scope="col" className={HEAD}>
                  {gt({ context: "table column naming a usage limit" })`Limit`}
                </th>
                <th scope="col" className={`${HEAD} w-2/5 min-w-15 @min-[35rem]/limits:w-[30%]`}>
                  <span className="sr-only">
                    {gt({ context: "table column with usage bars per account" })`Usage by account`}
                  </span>
                </th>
                <th scope="col" className={`${HEAD} text-end`}>
                  {showUsed
                    ? gt({ context: "consumed usage" })`Used`
                    : gt({ context: "remaining usage" })`Left`}
                </th>
                <th scope="col" className={`${HEAD} ${WIDE_CELL}`}>
                  {gt({ context: "how fast usage is spent compared to an even pace" })`Pace`}
                </th>
                <th scope="col" className={`${HEAD} ${WIDE_CELL}`}>
                  {gt({ context: "table column with provider accounts" })`Accounts`}
                </th>
                <th scope="col" className={`${HEAD} text-end`}>
                  {gt({
                    context: "table column with the time left until a limit resets",
                  })`Resets in`}
                </th>
                <th scope="col" className={`${HEAD} ${WIDE_CELL} text-end`}>
                  {gt({ context: "table column with the time a limit resets" })`Resets at`}
                </th>
              </tr>
            </thead>
            {pools.map((pool) => (
              <PoolRows
                key={pool.driver}
                pool={pool}
                now={now}
                links={links.filter((link) => link.driver === pool.driver)}
              />
            ))}
            {quotaSources.map((source) => (
              <tbody key={source.key} className="border-t border-border/80">
                {source.quotaAccounts?.flatMap((account, accountIndex) =>
                  account.windows.map((window, windowIndex) => {
                    const reading = limitReading(window, now, showUsed);
                    return (
                      <LimitTableRow
                        key={JSON.stringify([account.id, window.id])}
                        provider={
                          accountIndex === 0 && windowIndex === 0 ? (
                            <ProviderHeading
                              icon={<GaugeIcon aria-hidden className="size-4 shrink-0" />}
                              label={source.label}
                              rows={(source.quotaAccounts ?? []).reduce(
                                (count, entry) => count + entry.windows.length,
                                0,
                              )}
                            />
                          ) : null
                        }
                        label={window.label}
                        detail={
                          <>
                            <span className="@min-[35rem]/limits:hidden">{source.label} · </span>
                            {account.label}
                          </>
                        }
                        reading={reading}
                        meters={
                          <span className="flex h-6.5 items-center *:flex-1 pointer-coarse:h-8">
                            <LimitMeter reading={reading} size="regular" />
                          </span>
                        }
                        now={now}
                      />
                    );
                  }),
                )}
              </tbody>
            ))}
            {unplacedLinks.map((link) => (
              <ExternalLinkRow key={`${link.driver}:${link.url}`} link={link} />
            ))}
          </table>
        </AccountPopoverContext>
      ) : null}
      <Popover handle={popover} actionsRef={popoverActions}>
        {({ payload }) =>
          payload ? (
            <AccountPopover
              handle={popover}
              actions={popoverActions}
              payload={payload}
              pools={pools}
              now={now}
            />
          ) : null
        }
      </Popover>
      <LimitNotices notices={notices} />
    </div>
  );
}

function PoolRows({
  pool,
  now,
  links,
}: {
  readonly pool: LimitPool;
  readonly now: number;
  readonly links: readonly ExternalUsageLink[];
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const m = useMessages();
  const label = providerClients.get(pool.driver)?.label ?? String(pool.driver);
  const windows = displayLimitWindows(pool);
  return (
    <tbody className="border-t border-border/80">
      {windows.map((window, index) => {
        const details =
          pool.driver === "cursor" ? cursorUsageWindowDetails(window.id, pool, m) : undefined;
        const reading = limitReading(window, now, showUsed);
        // Reset credits belong to an account, not a limit, so they show once: on its first row.
        const credits = creditAccounts(window, windows.slice(0, index));
        return (
          <LimitTableRow
            key={`${window.kind}:${window.id}`}
            provider={
              index === 0 ? (
                <ProviderHeading
                  icon={
                    <ProviderInstanceIcon
                      driverKind={pool.driver}
                      displayName={label}
                      indicatorBackground="var(--background)"
                      className="size-4"
                      iconClassName="size-4"
                    />
                  }
                  label={label}
                  rows={windows.length}
                >
                  {links.map((link) => (
                    <ExternalUsageInfo key={link.url} link={link} />
                  ))}
                </ProviderHeading>
              ) : null
            }
            label={details?.label ?? window.label}
            description={details?.description}
            reading={reading}
            meters={
              <>
                <PoolMeters window={window} now={now} />
                <AccountReadings
                  window={window}
                  credits={credits}
                  now={now}
                  className="mt-1 mb-1.5 @min-[35rem]/limits:hidden"
                />
              </>
            }
            accounts={
              <AccountReadings window={window} credits={credits} now={now} className="*:min-h-5" />
            }
            now={now}
          />
        );
      })}
    </tbody>
  );
}

function ProviderHeading({
  icon,
  label,
  rows,
  children,
}: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly rows: number;
  readonly children?: ReactNode;
}) {
  return (
    <th scope="rowgroup" rowSpan={rows} className="w-6 pe-2 text-start align-top font-medium">
      <span className="flex min-h-6.5 flex-wrap items-center gap-2 pointer-coarse:min-h-8 @min-[35rem]/limits:flex-nowrap">
        {icon}
        <span className="sr-only @min-[35rem]/limits:not-sr-only">
          <span className="block max-w-40 truncate">{label}</span>
        </span>
        {children}
      </span>
    </th>
  );
}

function LimitTableRow({
  provider,
  label,
  detail,
  description,
  reading,
  meters,
  accounts,
  now,
}: {
  readonly provider: ReactNode;
  readonly label: string;
  /** The account a custom source reports the limit for. */
  readonly detail?: ReactNode;
  readonly description?: string | undefined;
  readonly reading: LimitReading;
  readonly meters: ReactNode;
  readonly accounts?: ReactNode;
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const { pace, reset, restoresPercent } = reading;
  const upcoming = reset !== null && reset.remainingMs > 0;
  return (
    <tr>
      {provider}
      <th scope="row" className={`${CELL} text-start font-normal`}>
        <span className="block max-w-21 @min-[35rem]/limits:max-w-40 @min-[35rem]/limits:truncate">
          {description ? (
            <SharedTooltipTrigger
              render={
                <span
                  tabIndex={0}
                  className="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                />
              }
              label={description}
            >
              {label}
              <span className="sr-only">. {description}</span>
            </SharedTooltipTrigger>
          ) : (
            label
          )}
          {detail ? <span className="block truncate text-muted-foreground">{detail}</span> : null}
        </span>
      </th>
      <td className="pe-3 align-top">{meters}</td>
      <td className={`${CELL} text-end`}>
        <LimitValue reading={reading} />
      </td>
      <td className={`${CELL} ${WIDE_CELL} whitespace-nowrap text-muted-foreground`}>
        {pace ? (
          <span className="flex items-center gap-1">
            <PaceIcon pace={pace} />
            <span aria-hidden>{m(PACE_WORD[pace])}</span>
          </span>
        ) : null}
      </td>
      <td className={`${WIDE_CELL} py-0.75 pe-3 align-top pointer-coarse:py-1.5`}>{accounts}</td>
      <td className={`${CELL} text-end whitespace-nowrap tabular-nums`}>
        {upcoming && restoresPercent !== null ? (
          <span className="hidden text-muted-foreground @min-[35rem]/limits:inline">
            +{restoresPercent}%{" "}
          </span>
        ) : null}
        {reset === null
          ? "–"
          : upcoming
            ? formatDuration(reset.remainingMs, m)
            : gt({ context: "a usage limit is resetting" })`now`}
      </td>
      <td
        className={`${CELL} ${WIDE_CELL} text-end whitespace-nowrap text-muted-foreground tabular-nums`}
      >
        {upcoming ? formatUpcomingTimestamp(reset.iso, timestampFormat, now, undefined, m) : null}
      </td>
    </tr>
  );
}

/** A provider whose limits only its own site can show. */
function ExternalLinkRow({ link }: { readonly link: ExternalUsageLink }) {
  return (
    <tbody className="border-t border-border/80">
      <tr>
        <td colSpan={8} className="py-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex size-4 shrink-0 items-center justify-center">
              {link.url === CHATGPT_USAGE_URL ? (
                <OpenAI className="size-4" aria-hidden="true" />
              ) : (
                <ProviderInstanceIcon
                  driverKind={link.driver}
                  displayName={link.label}
                  className="size-4"
                  iconClassName="size-4"
                />
              )}
            </span>
            <div className="min-w-0 flex-1 basis-60">
              <span className="font-medium">{link.label}</span>
              <span className="ms-2 break-words text-muted-foreground">
                {link.accounts.join(", ")}
              </span>
              <p className="text-muted-foreground empty:hidden">
                <ExternalUsageMessage link={link} />
              </p>
            </div>
            <ManageUsageButton link={link} />
          </div>
        </td>
      </tr>
    </tbody>
  );
}
