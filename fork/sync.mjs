/**
 * Merges new official releases into `stable` and `nightly`, then releases whatever changed.
 * `--now` takes the newest nightly even if today's was already taken. `--dry-run` only prints.
 * @author Braydon (Rainnny)
 */
import * as NodeChildProcess from "node:child_process";

import { gh, reportProblem } from "./github.mjs";
import {
  UPSTREAM_REPOSITORY,
  baseTag,
  fetchUpstreamTags,
  git,
  newestTag,
  parseTag,
  releasedTags,
  upstreamRef,
} from "./versions.mjs";

// A failed release is tried again after this long, in case the cause was a download or an outage.
const RELEASE_RETRY_SECONDS = 6 * 60 * 60;

const now = process.argv.includes("--now");
const dryRun = process.argv.includes("--dry-run");

class MergeConflict extends Error {}

function isAncestor(ancestor, commit) {
  const { status } = NodeChildProcess.spawnSync("git", [
    "merge-base",
    "--is-ancestor",
    ancestor,
    commit,
  ]);
  if (status !== 0 && status !== 1) {
    throw new Error(`Could not compare ${ancestor} with ${commit}.`);
  }
  return status === 0;
}

/** Merges without touching the working tree and returns the resulting commit. */
function merge(commit, other, label) {
  if (isAncestor(other, commit)) {
    return commit;
  }
  const result = NodeChildProcess.spawnSync(
    "git",
    ["merge-tree", "--write-tree", "--name-only", "--no-messages", commit, other],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  const [tree, ...conflicts] = result.stdout.trim().split("\n");
  if (result.status === 1) {
    throw new MergeConflict(
      `could not merge ${label}. These files conflict:\n\n${conflicts.map((file) => `- \`${file}\``).join("\n")}`,
    );
  }
  if (result.status !== 0) {
    throw new Error(`git merge-tree failed: ${result.stderr}`);
  }
  return git("commit-tree", tree, "-p", commit, "-p", other, "-m", `Sync ${label}`);
}

/** Lists official releases whose files are public. A tag alone can still be building. */
function publishedUpstreamTags() {
  const latest = gh("api", `repos/${UPSTREAM_REPOSITORY}/releases/latest`, "--jq", ".tag_name");
  const recent = gh(
    "api",
    `repos/${UPSTREAM_REPOSITORY}/releases?per_page=50`,
    "--jq",
    ".[] | select(.draft | not) | .tag_name",
  );
  return [latest, ...recent.split("\n")];
}

function isNewNightlyDue(current, newest) {
  const dateOf = (tag) => parseTag("nightly", tag)[3];
  return now || dateOf(newest) > dateOf(current);
}

/** Runs one branch's merges and returns its new head, or null when it needs a person. */
function syncBranch(branch, mergeAll) {
  const head = git("rev-parse", `refs/remotes/origin/${branch}`);
  const title = `The ${branch} branch could not be synced`;
  let synced;
  try {
    synced = mergeAll(head);
  } catch (error) {
    if (!(error instanceof MergeConflict)) {
      throw error;
    }
    const problem = `The sync ${error.message}\n\n\`${branch}\` stays on its last working version until this is merged by hand and pushed.`;
    console.log(problem);
    if (!dryRun) {
      reportProblem(title, problem);
    }
    return null;
  }
  console.log(`${branch}: ${head === synced ? "up to date" : `${head} -> ${synced}`}`);
  if (!dryRun) {
    if (head !== synced) {
      git("push", "origin", `${synced}:refs/heads/${branch}`);
    }
    reportProblem(title, null);
  }
  return synced;
}

/** Starts a release unless this exact commit is already released or was tried recently. */
function releaseIfNeeded(branch, head) {
  const tag = newestTag(branch, releasedTags());
  const [releasedFrom, attemptedFrom] = [
    tag && `refs/tags/${tag}`,
    `refs/heads/build/${branch}`,
  ].map((ref) => {
    if (!ref || !git("ls-remote", "origin", ref)) {
      return undefined;
    }
    git("fetch", "--quiet", "--no-tags", "--filter=blob:none", "origin", ref);
    const [parent, time] = git("log", "-1", "--format=%P %ct", "FETCH_HEAD").split(" ");
    return { parent, time: Number(time) };
  });
  const attemptedRecently =
    attemptedFrom?.parent === head &&
    Date.now() / 1000 - attemptedFrom.time < RELEASE_RETRY_SECONDS;
  if (releasedFrom?.parent === head || attemptedRecently) {
    console.log(`${branch}: no release needed`);
    return;
  }
  console.log(`${branch}: starting a release`);
  if (!dryRun) {
    gh("workflow", "run", "fork-release.yml", "--ref", branch);
  }
}

/** Official workflows deploy official services, so new ones are switched off as they arrive. */
function disableUpstreamWorkflows() {
  const workflows = gh(
    "api",
    "--paginate",
    "repos/{owner}/{repo}/actions/workflows?per_page=100",
    "--jq",
    '.workflows[] | select(.state == "active") | "\\(.id) \\(.path)"',
  );
  for (const line of workflows.split("\n").filter(Boolean)) {
    const [id, path] = line.split(" ");
    // release-desktop.yml only runs when the fork's own release workflow calls it.
    if (!/^\.github\/workflows\/(?!fork-|release-desktop\.yml$)/.test(path)) {
      continue;
    }
    console.log(`Disabling ${path}`);
    if (!dryRun) {
      gh("api", "--method", "PUT", `repos/{owner}/{repo}/actions/workflows/${id}/disable`);
    }
  }
}

disableUpstreamWorkflows();
fetchUpstreamTags();
const published = publishedUpstreamTags();

const stableHead = syncBranch("stable", (head) => {
  const newest = newestTag("stable", published);
  return merge(head, upstreamRef(newest), newest);
});
const nightlyHead = syncBranch("nightly", (head) => {
  const newest = newestTag("nightly", published);
  const official = isNewNightlyDue(baseTag("nightly", head), newest)
    ? merge(head, upstreamRef(newest), newest)
    : head;
  return merge(official, stableHead ?? "refs/remotes/origin/stable", "stable");
});

for (const [branch, head] of [
  ["stable", stableHead],
  ["nightly", nightlyHead],
]) {
  if (head) {
    releaseIfNeeded(branch, head);
  }
}
