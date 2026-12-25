/**
 * Picks which providers the thread details panel lists under usage limits, and in what order.
 *
 * @author Braydon (Rainnny)
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderUsageWindow,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts/providerUsageLimits";
import { isProviderAvailable, type ServerProvider } from "@t3tools/contracts/server";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  instanceHubs,
  type LimitAccount,
  type LimitPoolWindow,
  windowLimitsModel,
} from "@t3tools/shared/usageLimits";
import { limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import * as Arr from "effect/Array";

import { type LimitReading, tighterLimit } from "../../usage/limitReading";
import { resolveThreadDetailsLimits, resolveThreadHttpQuotas } from "../ThreadDetailsUsage.logic";

/** One line in the panel: a provider, or one account of a custom HTTP quota source. */
export interface UsageLine {
  readonly key: string;
  readonly driver: ServerProvider["driver"];
  /** The user's name for the provider. Null falls back to the driver's name. */
  readonly name: string | null;
  /** The HTTP quota account the line covers. */
  readonly accountLabel: string | undefined;
  /** The login behind a line that covers exactly one other account. */
  readonly account: LimitAccount | null;
  /** The chat's own provider. */
  readonly own: boolean;
  readonly windows: ReadonlyArray<{
    readonly key: string;
    readonly window: ServerProviderUsageWindow | LimitPoolWindow;
  }>;
}

// collectLimitAccounts keys its input by environment; the panel reads one, so any id serves. It
// matches resolveThreadDetailsLimits, whose account keys the other lines are checked against.
const PANEL_ENVIRONMENT = EnvironmentId.make("thread-details");

const windowKey = (window: Pick<ServerProviderUsageWindow, "id" | "kind">) =>
  `${window.kind}:${window.id}`;

function quotaLines(
  provider: ServerProvider,
  own: boolean,
  sources: UsageLimitSourceSnapshots,
): readonly UsageLine[] {
  const quotas = resolveThreadHttpQuotas(provider.instanceId, sources);
  return Object.values(Arr.groupBy(quotas, ({ accountLabel }) => accountLabel)).map((windows) => ({
    key: JSON.stringify([
      ...(own ? [] : [provider.instanceId]),
      provider.driver,
      windows[0].accountLabel,
    ]),
    driver: provider.driver,
    name: provider.displayName?.trim() || null,
    accountLabel: windows[0].accountLabel,
    account: null,
    own,
    windows,
  }));
}

/**
 * The chat's own provider first, read for its model as before, then every other enabled and
 * signed-in provider with limits. Other logins of one provider pool into a single line, as on the
 * Usage page, and an account the chat's own line already covers is not listed twice.
 */
export function resolveUsageLines(
  providerInstanceId: ProviderInstanceId | null,
  model: string | null,
  providers: readonly ServerProvider[],
  sources: UsageLimitSourceSnapshots,
  now: number,
) {
  const provider = providers.find((entry) => entry.instanceId === providerInstanceId);
  const resolved = resolveThreadDetailsLimits(providerInstanceId, model, providers, sources, now);
  const ownLimits = resolved?.kind === "instance" ? resolved.limits : null;
  // The panel says only that the chat's own limits are missing, never another provider's.
  const unavailable = ownLimits !== null && limitsNotice(ownLimits) !== null ? ownLimits : null;
  const lines: UsageLine[] = [];
  const ownAccounts = new Set<string>();

  if (provider && resolved) {
    ownAccounts.add(`${PANEL_ENVIRONMENT}:${provider.instanceId}`);
    if (resolved.kind === "pool") {
      for (const window of resolved.windows) {
        for (const { account } of window.columns) ownAccounts.add(account.key);
      }
      const byDriver = Arr.groupBy(
        resolved.windows,
        (window) => window.members[0]?.account.driver ?? provider.driver,
      );
      for (const windows of Object.values(byDriver)) {
        const driver = windows[0].members[0]?.account.driver ?? provider.driver;
        lines.push({
          key: JSON.stringify([driver, undefined]),
          driver,
          name: null,
          accountLabel: undefined,
          account: null,
          own: true,
          windows: windows.map((window) => ({ key: windowKey(window), window })),
        });
      }
    } else if (!unavailable) {
      lines.push({
        key: JSON.stringify([provider.driver, undefined]),
        driver: provider.driver,
        name: provider.displayName?.trim() || null,
        accountLabel: undefined,
        account: null,
        own: true,
        windows: resolved.limits.windows.map((window) => ({ key: windowKey(window), window })),
      });
    }
  }
  if (provider) lines.push(...quotaLines(provider, true, sources));

  const signedIn = providers.filter(
    (entry) =>
      entry.enabled &&
      entry.installed &&
      isProviderAvailable(entry) &&
      entry.auth.status !== "unauthenticated",
  );
  // Merged accounts keep the key of the first report, so the chat's own reports go first.
  const ownFirst = <T>(items: readonly T[], isOwn: (item: T) => boolean) => [
    ...items.filter(isOwn),
    ...items.filter((item) => !isOwn(item)),
  ];
  const ordered = ownFirst(signedIn, (entry) => entry === provider);
  const drivers = new Set(signedIn.map((entry) => entry.driver));
  const ownHubs = new Set(provider ? instanceHubs(provider, sources) : []);
  const accounts = collectLimitAccounts(
    new Map([
      [
        PANEL_ENVIRONMENT,
        {
          entry: { target: { label: "" } },
          serverConfig: {
            providers: ordered,
            usageLimitSources: ownFirst(sources, (source) => ownHubs.has(source)).map((source) => ({
              ...source,
              accounts: source.accounts.filter((account) => drivers.has(account.driver)),
            })),
          },
        },
      ],
    ]),
  ).filter((account) => !ownAccounts.has(account.key));
  const pools = new Map(collectLimitPools(accounts, now).map((pool) => [pool.driver, pool]));
  for (const entry of ordered) {
    const pool = pools.get(entry.driver);
    if (pool) {
      pools.delete(entry.driver);
      const account = pool.accounts.length === 1 ? pool.accounts[0]! : null;
      lines.push({
        key: JSON.stringify(["other", pool.driver]),
        driver: pool.driver,
        name: account?.displayName ?? null,
        accountLabel: undefined,
        account,
        own: false,
        windows: displayLimitWindows(pool).map((window) => ({ key: windowKey(window), window })),
      });
    }
    if (entry !== provider) lines.push(...quotaLines(entry, false, sources));
  }
  return { provider, unavailable, lines };
}

/**
 * The limit a collapsed line names: the closest to running out. On the chat's own line, a limit
 * that cannot block the chat's model only counts when there is no other.
 */
export function headlineLimit<T extends { readonly reading: LimitReading }>(
  limits: readonly T[],
  model: string | null,
): T | undefined {
  const applies = ({ reading: { window } }: T) => {
    if (model === null) return true;
    const modelIds = "members" in window ? window.members[0]?.window.modelIds : window.modelIds;
    return windowLimitsModel(window, model) && (modelIds?.includes(model) ?? true);
  };
  const relevant = limits.filter(applies);
  return [...(relevant.length > 0 ? relevant : limits)].sort((left, right) =>
    tighterLimit(left.reading, right.reading),
  )[0];
}
