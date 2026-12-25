/**
 * What the limits table shows for one account's bar: who it is, its reading and its reset credits.
 *
 * @author Braydon (Rainnny)
 */
import type { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import {
  displayLimitWindows,
  type LimitAccount,
  type LimitPool,
  type LimitPoolMember,
  type LimitPoolWindow,
  paceRemainingPercent,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { formatResetsIn, resetCreditChoices } from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react";
import { createContext, type ReactNode, type RefObject, useLayoutEffect } from "react";

import { useClientSettings, usePrimarySettings } from "../../../hooks/useSettings";
import { formatUpcomingTimestamp } from "../../../timestampFormat";
import { ProviderInstanceIcon } from "../../chat/ProviderInstanceIcon";
import { providerClients } from "../../settings/providerDriverMeta";
import { RedactedSensitiveText } from "../../settings/RedactedSensitiveText";
import { Button } from "../../ui/button";
import { type PopoverCreateHandle, PopoverPopup } from "../../ui/popover";
import type { useResetCredit } from "../UsageLimits";
import { AccountChip } from "../UsageLimitsPooled";

/** The account and limit a bar opens the popover for. */
export interface AccountPayload {
  readonly account: LimitAccount;
  readonly window: LimitPoolMember["window"];
  readonly reset: LimitPoolWindow["resets"][number] | undefined;
  readonly redeem: ReturnType<typeof useResetCredit> | null;
}

type AccountPopoverHandle = ReturnType<typeof PopoverCreateHandle<AccountPayload>>;

/** One popover serves every bar in the table, so moving between bars moves it. */
export const AccountPopoverContext = createContext<AccountPopoverHandle | null>(null);

/** The open popover. It closes itself once the bar it describes is gone. */
export function AccountPopover({
  handle,
  actions,
  payload,
  pools,
  now,
}: {
  readonly handle: AccountPopoverHandle;
  readonly actions: RefObject<PopoverPrimitive.Root.Actions | null>;
  readonly payload: AccountPayload;
  readonly pools: readonly LimitPool[];
  readonly now: number;
}) {
  const { account, window, reset, redeem } = payload;
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const gt = useGT();
  const m = useMessages();
  const available = pools.some((pool) =>
    displayLimitWindows(pool).some(({ members }) =>
      members.some(
        (member) =>
          member.account.key === account.key &&
          member.window.id === window.id &&
          member.window.kind === window.kind &&
          Boolean(member.account.redeem) === Boolean(redeem),
      ),
    ),
  );
  // An exit transition would slide the popup to the viewport origin without its trigger.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes and unmounts the Base UI popup before paint when its trigger is gone
  useLayoutEffect(() => {
    if (available) return;
    handle.close();
    actions.current?.unmount();
  }, [available, handle, actions]);

  const providerLabel = providerClients.get(account.driver)?.label ?? String(account.driver);
  const timeLeft = paceRemainingPercent(window, now);
  const resetsIn = formatResetsIn(window, now, m, "in");
  const signedIn = account.environments.length > 0;
  const where = signedIn
    ? account.environments.map((environment) => environment.label).join(", ")
    : account.sourceLabel;
  const choices =
    redeem && account.redeem && account.limits.resetCredits?.availableCount
      ? resetCreditChoices(account.limits.resetCredits, account.redeem.input, now, true, m)
      : [];
  return (
    <PopoverPopup side="top" sideOffset={6}>
      <div className="flex w-72 max-w-[calc(100vw-3rem)] flex-col gap-2.5 text-xs">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-center gap-2 text-sm font-medium text-foreground">
            {account.redeem ? (
              <ProviderInstanceIcon
                driverKind={account.driver}
                displayName={account.displayName ?? providerLabel}
                accentColor={account.accentColor}
                showBadge={Boolean(account.displayName)}
                indicatorBackground="var(--popover)"
                className="size-5"
                iconClassName="size-4 text-foreground/80"
              />
            ) : account.email ? (
              <AccountChip email={account.email} />
            ) : null}
            <span dir="auto" className="truncate">
              {account.displayName ?? providerLabel}
            </span>
          </span>
          {account.email ? (
            <RedactedSensitiveText
              value={account.email}
              ariaLabel={gt`Toggle account email visibility`}
              revealTooltip={gt`Click to reveal email`}
              hideTooltip={gt`Click to hide email`}
              className="w-fit"
            />
          ) : null}
        </div>
        {account.plan || where ? (
          <dl className="flex flex-col gap-1 border-t border-border/60 pt-2.5">
            {account.plan ? (
              <Detail label={gt({ context: "subscription plan" })`Plan`}>{account.plan}</Detail>
            ) : null}
            {where ? (
              <Detail
                label={
                  signedIn ? gt`Signed in` : gt({ context: "signed in through a source" })`Via`
                }
              >
                {where}
              </Detail>
            ) : null}
          </dl>
        ) : null}
        <dl className="flex flex-col gap-1 border-t border-border/60 pt-2.5">
          <Detail
            label={
              showUsed
                ? gt({ context: "consumed usage" })`Used`
                : gt({ context: "remaining usage" })`Left`
            }
          >
            {usageLimitDisplayPercent(remainingPercent(window), showUsed)}%
          </Detail>
          {window.resetsAt ? (
            <Detail label={gt({ context: "when the usage window resets" })`Resets`}>
              {formatUpcomingTimestamp(window.resetsAt, timestampFormat, now, undefined, m)}
              {resetsIn ? ` · ${resetsIn}` : ""}
            </Detail>
          ) : null}
          {timeLeft !== null ? (
            <Detail label={gt`Even pace`}>
              {showUsed
                ? gt`${{ elapsed: usageLimitDisplayPercent(timeLeft, true) }}% used by now`
                : gt`${{ timeLeft }}% left by now`}
            </Detail>
          ) : null}
          {reset && reset.restoresPercent > 0 ? (
            <Detail label={gt({ context: "a reset credit restores part of the pool" })`Restores`}>
              {gt`+${{ percent: reset.restoresPercent }}% of pool`}
            </Detail>
          ) : null}
        </dl>
        {choices.length > 0 && redeem ? (
          <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2.5 text-muted-foreground">
            {choices.map((choice) => (
              <span key={choice.key} className="flex items-center gap-3">
                <span className="tabular-nums">{choice.summary}</span>
                {choice.availableCount > 0 ? (
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={redeem.busyKey !== null || !redeem.canManageProviders}
                    className="ms-auto"
                    onClick={() => {
                      handle.close();
                      redeem.confirm(choice);
                    }}
                  >
                    {redeem.busyKey === choice.key ? gt`Using…` : choice.actionLabel}
                  </Button>
                ) : null}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </PopoverPopup>
  );
}

function Detail({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-foreground tabular-nums">{children}</dd>
    </div>
  );
}
