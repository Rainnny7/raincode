/**
 * Puts a usage limit into words, for the thread panel's tooltips and screen-reader labels.
 *
 * @author Braydon (Rainnny)
 */
import {
  type LimitPace,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { formatDuration, formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { msg, useGT, useMessages } from "gt-react";

import { useClientSettings, usePrimarySettings } from "../../../hooks/useSettings";
import { formatUpcomingTimestamp } from "../../../timestampFormat";
import { providerClients } from "../../settings/providerDriverMeta";
import type { LimitReading } from "../../usage/limitReading";
import { AccountChip, accountInitials } from "../../usage/UsageLimitsPooled";
import { poolSources } from "../ThreadDetailsUsage.logic";

const PACE_LABEL: Record<LimitPace, string> = {
  ahead: msg("Ahead of pace"),
  on: msg("On pace"),
  under: msg("Under pace"),
};

type LimitDescription = ReturnType<ReturnType<typeof useDescribeLimit>>;

/** Returns a function that describes one limit, including every account it pools. */
export function useDescribeLimit(now: number) {
  const gt = useGT();
  const m = useMessages();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);

  return (reading: LimitReading) => {
    const { window, pool, left, displayed, pace, timeLeft, restoresPercent } = reading;
    const label = window.label;
    const count = pool?.members.length ?? 1;
    const title = showUsed
      ? count > 1
        ? gt`${{ label }}: ${{ used: displayed }}% used across ${{ accounts: count }} accounts`
        : gt`${{ label }}: ${{ used: displayed }}% used`
      : count > 1
        ? gt`${{ label }}: ${{ left }}% left across ${{ accounts: count }} accounts`
        : gt`${{ label }}: ${{ left }}% left`;

    const reset = reading.reset;
    const duration = reset ? formatDuration(reset.remainingMs, m) : "";
    const time = reset
      ? formatUpcomingTimestamp(reset.iso, timestampFormat, now, undefined, m)
      : "";
    const from = pool ? poolSources(pool) : null;
    const sources = from
      ? [...from.hubs, ...(from.signedIn && from.hubs.length > 0 ? [gt`Signed-in accounts`] : [])]
      : [];
    const timing = [
      pace && timeLeft !== null
        ? `${m(PACE_LABEL[pace])} · ${gt`${{ timeLeft }}% of the window left`}`
        : null,
      reset === null
        ? gt`No reset time reported`
        : reset.remainingMs <= 0
          ? gt`Resets now`
          : restoresPercent !== null
            ? gt`+${{ percent: restoresPercent }}% in ${{ duration }} · ${{ time }}`
            : gt`Resets in ${{ duration }} · ${{ time }}`,
      sources.length > 0 ? gt`From ${{ sources: sources.join(", ") }}` : null,
    ].filter((detail) => detail !== null);

    const accounts =
      pool && pool.columns.length > 1
        ? pool.columns.flatMap(({ account, window: accountWindow }) => {
            const name =
              account.displayName ??
              (account.email
                ? accountInitials(account.email)
                : (providerClients.get(account.driver)?.label ?? account.driver));
            const identity = {
              key: account.key,
              name,
              chipEmail: account.displayName ? null : (account.email ?? null),
              plan: account.plan,
            };
            if (accountWindow === null) {
              return pool.kind === "monthly" && account.limits.zeroSpendCap
                ? [
                    {
                      ...identity,
                      value: gt`$0 cap`,
                      resetsIn: null,
                      spoken: `${name}: ${gt`$0 cap`}`,
                    },
                  ]
                : [];
            }
            const remaining = remainingPercent(accountWindow);
            const used = usageLimitDisplayPercent(remaining, true);
            const resetsIn = formatResetsIn(accountWindow, now, m);
            return [
              {
                ...identity,
                value: showUsed ? gt`${{ used }}% used` : gt`${{ left: remaining }}% left`,
                resetsIn,
                spoken: [
                  showUsed
                    ? gt`${{ name }}: ${{ used }}% used`
                    : gt`${{ name }}: ${{ remaining }}% left`,
                  resetsIn,
                ]
                  .filter(Boolean)
                  .join(", "),
              },
            ];
          })
        : [];

    return {
      title,
      timing,
      accounts,
      spoken: [title, ...timing, ...accounts.map((account) => account.spoken)].join(". "),
    };
  };
}

/** One limit in a tooltip: its reading, pace, reset and the accounts behind it. */
export function LimitDetails({ description }: { readonly description: LimitDescription }) {
  return (
    <div className="flex flex-col gap-0.5 text-muted-foreground tabular-nums">
      <span className="text-foreground">{description.title}</span>
      {description.timing.map((detail) => (
        <span key={detail}>{detail}</span>
      ))}
      {description.accounts.map((account) => (
        <span key={account.key} className="flex items-center gap-1.5">
          {account.chipEmail ? <AccountChip email={account.chipEmail} /> : null}
          <span>
            {[
              account.chipEmail ? null : account.name,
              account.plan,
              account.value,
              account.resetsIn,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
      ))}
    </div>
  );
}
