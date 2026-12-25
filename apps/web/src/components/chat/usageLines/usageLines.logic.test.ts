/**
 * Which providers the thread details panel lists under usage limits.
 *
 * @author Braydon (Rainnny)
 */
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderUsageLimits,
  UsageLimitSourceSnapshot,
} from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { UsageLimitSourceId } from "@t3tools/contracts/usageLimitSourceId";
import { describe, expect, it } from "vite-plus/test";

import { resolveUsageLines } from "./usageLines.logic";

const now = Date.parse("2026-10-30T12:00:00.000Z");
const checkedAt = "2026-10-30T11:59:00.000Z";
const hubUrl = "http://127.0.0.1:8317";

const instanceIdOf = (name: string) => ProviderInstanceId.make(name.replaceAll(" ", "-"));

function limits(usedPercent: number): ServerProviderUsageLimits {
  return {
    checkedAt,
    windows: [{ id: "five_hour", kind: "session", label: "Session", usedPercent }],
  };
}

function instance(
  id: string,
  driver: string,
  overrides: Partial<ServerProvider> = {},
): ServerProvider {
  return {
    instanceId: instanceIdOf(id),
    driver: ProviderDriverKind.make(driver),
    displayName: id,
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated", email: `${id}@example.com` },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: limits(40),
    ...overrides,
  };
}

function listed(
  chat: string,
  providers: readonly ServerProvider[],
  sources: readonly UsageLimitSourceSnapshot[] = [],
) {
  const result = resolveUsageLines(instanceIdOf(chat), null, providers, sources, now);
  return {
    unavailable: result.unavailable !== null,
    lines: result.lines.map(({ driver, name, own, windows: [first] }) => ({
      driver,
      name,
      own,
      accounts: first && "members" in first.window ? first.window.members.length : 1,
    })),
  };
}

describe("resolveUsageLines", () => {
  it("lists the chat's provider first, then other signed-in providers with limits", () => {
    const signedOut = { auth: { status: "unauthenticated" } } as const;
    const unsupported: ServerProviderUsageLimits = {
      checkedAt,
      windows: [],
      unavailable: { reason: "unsupported" },
    };
    expect(
      listed("Work", [
        instance("Codex A", "codex"),
        instance("Codex B", "codex"),
        instance("Work", "claudeAgent"),
        instance("Home", "claudeAgent"),
        instance("Off", "cursor", { enabled: false }),
        instance("Signed out", "opencode", signedOut),
        instance("Needs access", "grok", {
          usageLimits: { checkedAt, windows: [], needsUsageAccess: true },
        }),
        instance("No limits", "kiro", { usageLimits: unsupported }),
      ]),
    ).toEqual({
      unavailable: false,
      lines: [
        { driver: "claudeAgent", name: "Work", own: true, accounts: 1 },
        { driver: "claudeAgent", name: "Home", own: false, accounts: 1 },
        { driver: "codex", name: null, own: false, accounts: 2 },
      ],
    });
  });

  it("does not repeat accounts the chat's hub already pools", () => {
    const hub: UsageLimitSourceSnapshot = {
      id: UsageLimitSourceId.make("Hub"),
      kind: "cliproxy",
      label: "Hub",
      origin: hubUrl,
      checkedAt,
      accounts: ["a", "b"].map((id) => ({
        id,
        driver: ProviderDriverKind.make("claudeAgent"),
        email: `${id}@example.com`,
        usageLimits: limits(20),
      })),
    };
    const other = { ...hub, id: UsageLimitSourceId.make("Other"), origin: "http://127.0.0.1:9000" };
    const routed = instance("Hub Claude", "claudeAgent", {
      auth: { status: "authenticated", endpoint: hubUrl },
      usageLimits: { checkedAt, windows: [], unavailable: { reason: "unsupported" } },
    });
    // "a" is also signed in directly, and both accounts also sit behind a second hub.
    const native = instance("a", "claudeAgent");
    expect(listed("Hub Claude", [native, routed], [other, hub])).toEqual({
      unavailable: false,
      lines: [{ driver: "claudeAgent", name: null, own: true, accounts: 2 }],
    });
  });

  it("reports missing limits only for the chat's own provider", () => {
    const access: ServerProviderUsageLimits = { checkedAt, windows: [], needsUsageAccess: true };
    const providers = [
      instance("Claude", "claudeAgent", { usageLimits: access }),
      instance("Codex", "codex"),
    ];
    expect(listed("Claude", providers).unavailable).toBe(true);
    expect(listed("Codex", providers)).toEqual({
      unavailable: false,
      lines: [{ driver: "codex", name: "Codex", own: true, accounts: 1 }],
    });
  });
});
