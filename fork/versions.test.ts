import { describe, expect, it } from "vite-plus/test";

import { newestTag, nextTag, nightliesToTry } from "./versions.mjs";

describe("nextTag", () => {
  it("keeps the official version for the first build on it", () => {
    expect(nextTag("stable", "v0.1.17", [])).toBe("v0.1.17");
    expect(nextTag("stable", "v0.1.18", ["v0.1.17", "v0.1.18-fork.2"])).toBe("v0.1.18");
    expect(
      nextTag("nightly", "v0.1.18-nightly.20261225.6750", [
        "v0.1.17",
        "v0.1.18-nightly.20261224.6733",
      ]),
    ).toBe("v0.1.18-nightly.20261225.6750");
  });

  it("numbers later builds between two official versions", () => {
    expect(nextTag("stable", "v0.1.17", ["v0.1.17"])).toBe("v0.1.18-fork.1");
    expect(nextTag("stable", "v0.1.17", ["v0.1.18-fork.9", "v0.1.17"])).toBe("v0.1.18-fork.10");
    expect(
      nextTag("nightly", "v0.1.18-nightly.20261224.6733", ["v0.1.18-nightly.20261224.6733"]),
    ).toBe("v0.1.18-nightly.20261224.6734");
  });
});

describe("newestTag", () => {
  it("ignores other channels and compares numerically", () => {
    expect(newestTag("stable", ["v0.1.9", "v0.1.10", "v0.1.11-nightly.20261224.1", "x"])).toBe(
      "v0.1.10",
    );
    expect(newestTag("nightly", ["v0.1.10"])).toBeUndefined();
  });
});

describe("nightliesToTry", () => {
  const nightly = (date: number, run: number) => `v0.1.18-nightly.202612${date}.${run}`;
  const published = [nightly(25, 9), nightly(26, 11), nightly(26, 12), nightly(27, 14), "v0.1.17"];

  it("starts with the newest and falls back to the last one of each earlier day", () => {
    expect(nightliesToTry(nightly(25, 9), published, false)).toEqual([
      nightly(27, 14),
      nightly(26, 12),
    ]);
  });

  it("takes one nightly a day unless asked for the newest", () => {
    const current = nightly(27, 13);
    expect(nightliesToTry(current, published, false)).toEqual([]);
    expect(nightliesToTry(current, published, true)).toEqual([nightly(27, 14)]);
  });
});
