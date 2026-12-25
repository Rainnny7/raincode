/**
 * The accounts behind one pooled limit: a bar segment each, their readings, and reset credits.
 *
 * @author Braydon (Rainnny)
 */
import {
  type LimitAccount,
  type LimitPoolWindow,
  remainingPercent,
} from "@t3tools/shared/usageLimits";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { part, plural, useGT, useMessages } from "gt-react";
import { TicketIcon } from "lucide-react";
import { use } from "react";

import { useClientSettings } from "../../../hooks/useSettings";
import { cn } from "../../../lib/utils";
import { providerClients } from "../../settings/providerDriverMeta";
import { Button } from "../../ui/button";
import { PopoverTrigger } from "../../ui/popover";
import { LimitMeter, LimitValue } from "../LimitMeter";
import { limitReading } from "../limitReading";
import { ResetCreditDialog, useResetCredit } from "../UsageLimits";
import { accountInitials, AccountName } from "../UsageLimitsPooled";
import { type AccountPayload, AccountPopoverContext } from "./AccountPopover";

const creditCount = (account: LimitAccount) => account.limits.resetCredits?.availableCount ?? 0;

/** Accounts with reset credits whose first row is this limit's, given the limits listed above it. */
export function creditAccounts(
  window: LimitPoolWindow,
  above: readonly LimitPoolWindow[],
): ReadonlySet<string> {
  const listed = new Set(above.flatMap(({ members }) => members.map(({ account }) => account.key)));
  return new Set(
    window.members.flatMap(({ account }) =>
      creditCount(account) > 0 && !listed.has(account.key) ? [account.key] : [],
    ),
  );
}

// By position: an account's key can hold an email address, which must not reach the page's markup.
const segmentId = (window: LimitPoolWindow, driver: string, position: number) =>
  `usage-limit-${driver}-${window.kind}-${window.id}-${position}`.replace(/\s+/g, "-");

/** The limit's bar, split into one button per account that opens the account's details. */
export function PoolMeters({
  window,
  now,
}: {
  readonly window: LimitPoolWindow;
  readonly now: number;
}) {
  const resets = new Map(window.resets.map((reset) => [reset.member.account.key, reset]));
  return (
    <div className="flex flex-wrap gap-x-0.75">
      {window.columns.map(({ account, window: accountWindow }, position) => {
        if (accountWindow === null) {
          return window.kind === "monthly" && account.limits.zeroSpendCap ? (
            <span
              key={account.key}
              aria-hidden
              className="h-1 min-w-0 flex-1 self-center rounded-full border border-dashed border-border"
            />
          ) : null;
        }
        const segment = {
          id: segmentId(window, account.driver, position),
          account,
          window: accountWindow,
          reset: resets.get(account.key),
          now,
        };
        return account.redeem ? (
          <RedeemableSegment key={account.key} {...segment} redeemAt={account.redeem} />
        ) : (
          <Segment key={account.key} {...segment} redeem={null} />
        );
      })}
    </div>
  );
}

/**
 * The confirm is a sibling of the popover, not a child: dialogs stack under popovers, and the
 * popover closes as the confirm opens.
 */
function RedeemableSegment({
  redeemAt,
  ...segment
}: Omit<Parameters<typeof Segment>[0], "redeem"> & {
  readonly redeemAt: NonNullable<LimitAccount["redeem"]>;
}) {
  const redeem = useResetCredit(redeemAt.environmentId);
  const gt = useGT();
  return (
    <>
      <Segment {...segment} redeem={redeem} />
      <ResetCreditDialog
        open={redeem.confirming}
        onOpenChange={redeem.setConfirming}
        choice={redeem.choice}
        onConfirm={() => void redeem.redeem()}
        disabled={!redeem.canManageProviders}
      />
      {/* The popover closed before the confirm, so progress and the outcome need a home outside it. */}
      {redeem.busyKey !== null || redeem.status ? (
        <span role="status" className="order-last basis-full pb-1.5 text-muted-foreground">
          <AccountName account={segment.account} className="font-medium text-foreground" />{" "}
          {redeem.busyKey !== null ? gt`Using reset credit…` : redeem.status}
        </span>
      ) : null}
    </>
  );
}

function Segment({
  id,
  now,
  ...payload
}: AccountPayload & { readonly id: string; readonly now: number }) {
  const { account, window } = payload;
  const popover = use(AccountPopoverContext) ?? undefined;
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const gt = useGT();
  const m = useMessages();
  const reading = limitReading(window, now, showUsed);
  const { displayed, timeLeft } = reading;
  const remaining = remainingPercent(window);
  const credits = creditCount(account);
  const name =
    account.displayName ??
    (account.email
      ? accountInitials(account.email)
      : (providerClients.get(account.driver)?.label ?? account.driver));
  const label = [
    showUsed
      ? gt`${{ name }}: ${{ used: displayed }}% used`
      : gt`${{ name }}: ${{ remaining }}% left`,
    formatResetsIn(window, now, m),
    timeLeft === null ? null : gt`${{ timeLeft }}% of the window left`,
    credits
      ? gt`${plural(
          { count: credits },
          {
            one: part`${{ count: credits }} reset credit banked`,
            other: part`${{ count: credits }} reset credits banked`,
          },
        )}`
      : null,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <PopoverTrigger
      id={id}
      handle={popover}
      payload={payload}
      openOnHover
      render={
        <button
          type="button"
          aria-label={label}
          className="flex h-6.5 min-w-0 flex-1 cursor-pointer items-center rounded-sm outline-none *:flex-1 hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-black/[0.035] pointer-coarse:h-8 dark:hover:bg-white/[0.08] dark:data-popup-open:bg-white/[0.08]"
        />
      }
    >
      <LimitMeter reading={reading} size="regular" />
    </PopoverTrigger>
  );
}

/**
 * Each pooled account's own percentage, so the combined one cannot hide an account that is nearly
 * out, plus a button for the reset credits it has banked.
 */
export function AccountReadings({
  window,
  credits,
  now,
  className,
}: {
  readonly window: LimitPoolWindow;
  /** Accounts whose reset credits this row shows. */
  readonly credits: ReadonlySet<string>;
  readonly now: number;
  readonly className?: string;
}) {
  const popover = use(AccountPopoverContext);
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const gt = useGT();
  const pooled = window.columns.length > 1;
  if (!pooled && credits.size === 0) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-0.5", className)}>
      {window.columns.map(({ account, window: accountWindow }, position) => {
        const capped =
          accountWindow === null &&
          window.kind === "monthly" &&
          Boolean(account.limits.zeroSpendCap);
        if (accountWindow === null && !capped) return null;
        const count = credits.has(account.key) ? creditCount(account) : 0;
        if (!pooled && count === 0) return null;
        return (
          <span key={account.key} className="inline-flex min-w-0 items-center gap-1">
            {pooled ? (
              <>
                <AccountName account={account} className="max-w-24 truncate" />
                {accountWindow ? (
                  <LimitValue reading={limitReading(accountWindow, now, showUsed)} />
                ) : (
                  <span className="whitespace-nowrap text-muted-foreground">{gt`$0 cap`}</span>
                )}
              </>
            ) : null}
            {count > 0 ? (
              <Button
                size="micro"
                variant="ghost-muted"
                aria-label={gt`${plural(
                  { count },
                  {
                    one: part`${{ count }} reset credit banked`,
                    other: part`${{ count }} reset credits banked`,
                  },
                )}`}
                onClick={() => popover?.open(segmentId(window, account.driver, position))}
              >
                <TicketIcon aria-hidden className="size-3" />
                {count}
              </Button>
            ) : null}
          </span>
        );
      })}
    </div>
  );
}
