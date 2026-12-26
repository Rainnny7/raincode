/**
 * Official pull requests this fork ships early, one commit each on a `pr/<number>` branch. They are
 * only added while a build is made, so one that stops fitting never blocks an official release.
 * @author Braydon (Rainnny)
 */
import { applyChange, isAncestor, MergeConflict } from "./merge.mjs";
import { git } from "./versions.mjs";

/**
 * Lists a channel's pull requests as a commit has them, each with the versions to try in order. A
 * `pr/<number>-<channel>` branch goes first, for when the channels need different versions.
 */
export function readPulls(channel, commit) {
  const heads = new Map(
    git("for-each-ref", "--format=%(refname:lstrip=4) %(objectname)", "refs/remotes/origin/pr/")
      .split("\n")
      .map((line) => line.split(" ")),
  );
  return JSON.parse(git("show", `${commit}:fork/pulls.json`))
    .filter((pull) => pull.channels.includes(channel))
    .map((pull) => ({
      ...pull,
      versions: [`${pull.number}-${channel}`, `${pull.number}`]
        .map((branch) => heads.get(branch))
        .filter(Boolean),
    }));
}

/** Names everything that decides what a build contains, so two builds can be compared. */
export function buildSource(channel, commit) {
  const pulls = readPulls(channel, commit).map((pull) => `${pull.number}@${pull.versions}`);
  return [commit, ...pulls].join(" ");
}

/** Whether a commit already has the official version of a pull request. */
export function isIncluded(commit, official) {
  if (!official.merged) {
    return false;
  }
  // A merge newer than the official releases fetched here is an unknown commit.
  return (
    git("rev-list", "--ignore-missing", "--max-count=1", official.merge_commit_sha) !== "" &&
    isAncestor(official.merge_commit_sha, commit)
  );
}

/**
 * Adds pull requests to a commit in order. Those that conflict, or need one that is not there, are
 * returned in `leftOut` with the reason. `included` holds the numbers the commit already has.
 */
export function addPulls(commit, pulls, included) {
  const present = new Set(included);
  const leftOut = [];
  let combined = commit;
  for (const pull of pulls) {
    const missing = pull.needs?.find((number) => !present.has(number));
    if (pull.versions.length === 0 || missing) {
      leftOut.push({ pull, reason: missing ? { missing } : { noBranch: true } });
      continue;
    }
    let conflict;
    for (const version of pull.versions) {
      try {
        const message = `${pull.title} (official pull request ${pull.number})`;
        combined = applyChange(combined, version, message);
        present.add(pull.number);
        break;
      } catch (error) {
        if (!(error instanceof MergeConflict)) {
          throw error;
        }
        conflict = error;
      }
    }
    if (!present.has(pull.number)) {
      leftOut.push({ pull, reason: { files: conflict.files } });
    }
  }
  return { commit: combined, leftOut };
}

/**
 * Finds the pull requests that break the checks by halving the list. `check` returns the output of
 * a failed run, or null. The last run is always on the pull requests that are kept.
 */
export function findBroken(pulls, check) {
  const broken = [];
  let kept = pulls;
  // The full list gets a second try, so an outage or a flaky test does not drop a feature.
  for (let output = check(kept) && check(kept); output !== null; output = check(kept)) {
    const ownFailure = broken.length === 0 ? check([]) : null;
    if (kept.length === 0 || ownFailure !== null) {
      throw new Error(`The checks fail without any pull request:\n${ownFailure ?? output}`);
    }
    let passing = 0;
    let failing = kept.length;
    while (failing - passing > 1) {
      const middle = Math.floor((passing + failing) / 2);
      const failure = check(kept.slice(0, middle));
      if (failure === null) {
        passing = middle;
      } else {
        failing = middle;
        output = failure;
      }
    }
    const pull = kept[failing - 1];
    broken.push({ pull, reason: { output } });
    kept = kept.filter((candidate) => candidate !== pull);
  }
  return broken;
}
