import { describe, expect, it } from "vite-plus/test";

import { findBroken } from "./pulls.mjs";

const pulls = [1, 2, 3, 4, 5].map((number) => ({ number }));

function runWith(isBroken: (numbers: ReadonlyArray<number>) => boolean) {
  const runs: Array<ReadonlyArray<number>> = [];
  const broken = findBroken(pulls, (kept: typeof pulls) => {
    const numbers = kept.map((pull) => pull.number);
    runs.push(numbers);
    return isBroken(numbers) ? `failed with ${numbers.join()}` : null;
  });
  return { broken, lastRun: runs.at(-1), runs: runs.length };
}

describe("findBroken", () => {
  it("checks once when everything passes", () => {
    expect(runWith(() => false)).toEqual({ broken: [], lastRun: [1, 2, 3, 4, 5], runs: 1 });
  });

  it("drops only the pull requests that break the build and ends on what is kept", () => {
    const { broken, lastRun } = runWith((numbers) => numbers.includes(2) || numbers.includes(5));
    expect(broken).toEqual([
      { pull: { number: 2 }, reason: { output: "failed with 1,2" } },
      { pull: { number: 5 }, reason: { output: "failed with 1,3,4,5" } },
    ]);
    expect(lastRun).toEqual([1, 3, 4]);
  });

  it("fails when the fork's own changes are broken", () => {
    expect(() => runWith(() => true)).toThrow("without any pull request");
  });
});
