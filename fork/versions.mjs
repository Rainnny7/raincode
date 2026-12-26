/**
 * Version rules for the fork: a later build on the same official release needs a higher number
 * that still sorts below the next official one, or installed apps would not update to it.
 * @author Braydon (Rainnny)
 */
import * as NodeChildProcess from "node:child_process";

export const UPSTREAM_REPOSITORY = "pingdotgg/t3code";

/** Where the official release tags are fetched to. */
export const UPSTREAM_REFS = "refs/upstream";
const STABLE_TAG = /^v(\d+)\.(\d+)\.(\d+)(?:-fork\.(\d+))?$/;
const NIGHTLY_TAG = /^v(\d+)\.(\d+)\.(\d+)-nightly\.(\d{8})\.(\d+)$/;

/** Runs git and returns its trimmed output. */
export function git(...args) {
  return NodeChildProcess.execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}

/** Splits a tag into numbers that sort in release order, or returns null for another channel. */
export function parseTag(channel, tag) {
  const match = (channel === "nightly" ? NIGHTLY_TAG : STABLE_TAG).exec(tag);
  // `X.Y.Z-fork.N` comes before `X.Y.Z`, as prereleases do in semver.
  return match && match.slice(1).map((part) => (part === undefined ? Infinity : Number(part)));
}

function compareParts(left, right) {
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) {
      return left[i] < right[i] ? -1 : 1;
    }
  }
  return 0;
}

/** Returns the highest version among the tags of one channel, or undefined. */
export function newestTag(channel, tags) {
  return tags
    .filter((tag) => parseTag(channel, tag))
    .sort((left, right) => compareParts(parseTag(channel, left), parseTag(channel, right)))
    .at(-1);
}

/**
 * Lists the official nightlies to move to, best first: the newest, then the last one of each
 * earlier day in case the newer ones conflict. Empty once today's was taken, unless `now` is set.
 */
export function nightliesToTry(current, published, now) {
  const [, , , currentDate] = parseTag("nightly", current);
  const lastOfDay = new Map();
  for (const tag of published) {
    const date = parseTag("nightly", tag)?.[3];
    if (date === undefined || newestTag("nightly", [tag, current]) === current) {
      continue;
    }
    lastOfDay.set(date, newestTag("nightly", [tag, lastOfDay.get(date) ?? tag]));
  }
  const dates = [...lastOfDay.keys()].sort((left, right) => right - left);
  if (!now && !(dates[0] > currentDate)) {
    return [];
  }
  return dates.map((date) => lastOfDay.get(date));
}

/** Picks the tag for the next build, given its official base and everything already released. */
export function nextTag(channel, base, releasedTags) {
  const newest = newestTag(channel, releasedTags);
  if (!newest || compareParts(parseTag(channel, base), parseTag(channel, newest)) > 0) {
    return base;
  }
  const [major, minor, patch, ...rest] = parseTag(channel, newest);
  if (channel === "nightly") {
    const [date, run] = rest;
    return `v${major}.${minor}.${patch}-nightly.${date}.${run + 1}`;
  }
  const [build] = rest;
  return build === Infinity
    ? `v${major}.${minor}.${patch + 1}-fork.1`
    : `v${major}.${minor}.${patch}-fork.${build + 1}`;
}

/** Fetches the official release tags into their own refs, away from the fork's tags. */
export function fetchUpstreamTags() {
  git(
    "fetch",
    "--quiet",
    "--no-tags",
    "--filter=blob:none",
    `https://github.com/${UPSTREAM_REPOSITORY}.git`,
    `+refs/tags/v*:${UPSTREAM_REFS}/v*`,
  );
}

/** Returns the full ref of a fetched official tag. */
export function upstreamRef(tag) {
  return `${UPSTREAM_REFS}/${tag}`;
}

/** Returns the newest official tag of a channel that a commit already contains. */
export function baseTag(channel, commit) {
  const refs = git(
    "for-each-ref",
    `--merged=${commit}`,
    `--format=%(refname:lstrip=2)`,
    `${UPSTREAM_REFS}/`,
  );
  const base = newestTag(channel, refs.split("\n"));
  if (!base) {
    throw new Error(`${commit} contains no official ${channel} release.`);
  }
  return base;
}

/** Lists the tags of the fork's own releases. */
export function releasedTags() {
  return git("ls-remote", "--tags", "--refs", "origin", "v*")
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("refs/tags/")[1]);
}
