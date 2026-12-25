/**
 * Turns a usage limit into the numbers and warning level its row shows.
 *
 * @author Braydon (Rainnny)
 */
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import {
  type LimitPoolWindow,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";

import { nextPoolReset } from "../chat/ThreadDetailsUsage.logic";

/** How urgent a limit is: an error at 10% left, a warning at 20% left or ahead of pace. */
export type LimitTone = "error" | "warning" | null;

/** One limit, or the same limit pooled over several accounts, read at a point in time. */
export type LimitReading = ReturnType<typeof limitReading>;

/**
 * `perAccount` counts every account in a pooled weekly limit once, as the thread panel does. The
 * Usage page instead weighs some plans by their capacity.
 */
export function limitReading(
  window: ServerProviderUsageWindow | LimitPoolWindow,
  now: number,
  showUsed: boolean,
  { perAccount = false }: { readonly perAccount?: boolean } = {},
) {
  const pool = "members" in window ? window : null;
  let left = pool ? pool.remainingPercent : remainingPercent(window);
  if (perAccount && pool?.kind === "weekly" && pool.members.length > 1) {
    const used = pool.members.reduce((sum, member) => sum + member.window.usedPercent, 0);
    left = Math.round(100 - used / pool.members.length);
  }
  const pace = pool ? pool.pace : paceOf(window, now);
  const timeLeft = pool ? pool.paceRemainingPercent : paceRemainingPercent(window, now);
  const next = pool && nextPoolReset(pool, now);
  // A pooled limit can be ahead on average but refill before it runs out.
  const untilReset = pool ? next && paceRemainingPercent(next.member.window, now) : timeLeft;
  const ahead =
    pace === "ahead" && left > 0 && untilReset !== null && left < untilReset && untilReset < 100;
  const tone: LimitTone = left <= 10 ? "error" : left <= 20 || ahead ? "warning" : null;
  const reported =
    "members" in window
      ? (next?.member.window.resetsAt ?? window.resets[0]?.member.window.resetsAt)
      : window.resetsAt;
  const resetAt = reported ? Date.parse(reported) : Number.NaN;
  return {
    window,
    pool,
    left,
    displayed: usageLimitDisplayPercent(left, showUsed),
    pace,
    /** Where even spending would be, in the direction the bar fills. */
    tick: timeLeft === null ? null : usageLimitDisplayPercent(timeLeft, showUsed),
    timeLeft,
    ahead,
    tone,
    /** How much of a pool the next reset gives back. */
    restoresPercent: pool && pool.members.length > 1 && next ? next.restoresPercent : null,
    /** The next reset, or the last known one once it has passed. */
    reset:
      reported && Number.isFinite(resetAt) ? { iso: reported, remainingMs: resetAt - now } : null,
  };
}

const TONE_RANK = { error: 0, warning: 1 };

/** Orders limits by how close they are to running out. */
export function tighterLimit(first: LimitReading, second: LimitReading): number {
  const rank = ({ tone }: LimitReading) => (tone ? TONE_RANK[tone] : 2);
  return rank(first) - rank(second) || first.left - second.left;
}
