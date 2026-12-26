/**
 * Merges new official releases into `stable` and `nightly`, then releases whatever changed.
 * `--now` takes the newest nightly even if today's was already taken. `--dry-run` only prints.
 * @author Braydon (Rainnny)
 */
import { gh, reportProblem } from "./github.mjs";
import { isAncestor, merge, MergeConflict } from "./merge.mjs";
import { buildSource } from "./pulls.mjs";
import {
  UPSTREAM_REFS,
  UPSTREAM_REPOSITORY,
  baseTag,
  fetchUpstreamTags,
  git,
  newestTag,
  nightliesToTry,
  releasedTags,
  upstreamRef,
} from "./versions.mjs";

// A failed release is tried again after this long, in case the cause was a download or an outage.
const RELEASE_RETRY_MILLISECONDS = 6 * 60 * 60 * 1000;
const NIGHTLY_REF = "refs/remotes/origin/nightly";
const GUIDE_URL = `https://github.com/${process.env.GH_REPO}/blob/stable/fork/AGENTS.md`;

const now = process.argv.includes("--now");
const dryRun = process.argv.includes("--dry-run");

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

/** Lists the conflicting files with the fork's changes to them, so it is clear what to keep. */
function describeConflict(head, files) {
  return files
    .map((file) => {
      const changes = git(
        "log",
        "--no-merges",
        "--format=%s",
        head,
        "--not",
        `--glob=${UPSTREAM_REFS}/*`,
        "--",
        file,
      );
      const list = changes.replace(/^(?=.)/gm, "  - ");
      return `- \`${file}\`${list && `, changed here by:\n${list}`}`;
    })
    .join("\n");
}

/**
 * Moves one branch to the first attempt that merges without conflicts and returns its head. Reports
 * the first conflict, even when a later attempt works.
 */
function syncBranch(branch, head, attempts) {
  let synced = head;
  let problem = null;
  for (const { label, run } of attempts) {
    try {
      synced = run();
      break;
    } catch (error) {
      if (!(error instanceof MergeConflict)) {
        throw error;
      }
      console.log(`${branch}: ${label} conflicts in ${error.files.join(", ")}`);
      problem ??= `\`${branch}\` cannot take ${label}. These files conflict:\n\n${describeConflict(head, error.files)}\n\nUntil this is fixed, \`${branch}\` stays on an older official version. Your own changes still ship. To fix it, follow [the guide](${GUIDE_URL}#an-official-release-conflicts).`;
    }
  }
  console.log(`${branch}: ${head === synced ? "no changes" : `${head} -> ${synced}`}`);
  if (problem) {
    console.log(problem);
  }
  if (!dryRun) {
    if (head !== synced) {
      git("push", "origin", `${synced}:refs/heads/${branch}`);
    }
    reportProblem(`The ${branch} branch could not be synced`, problem);
  }
  return synced;
}

/**
 * Merges an official stable release by way of `nightly`. Official stables start out as nightlies,
 * so `nightly` has already solved the conflicts up to there. Returns null when it has not.
 */
function mergeThroughNightly(head, official, label) {
  const commits = git(
    "rev-list",
    "--first-parent",
    NIGHTLY_REF,
    "--not",
    head,
    `--glob=${UPSTREAM_REFS}/*`,
  );
  const start = commits
    .split("\n")
    .filter(Boolean)
    .find((commit) => isAncestor(upstreamRef(baseTag("nightly", commit)), official));
  // Before pulls.json, `nightly` had the pull requests themselves, which must not reach `stable`.
  if (!start || !git("ls-tree", "--name-only", start, "fork/pulls.json")) {
    return null;
  }
  try {
    return merge(merge(start, official, label), head, "stable");
  } catch (error) {
    if (error instanceof MergeConflict) {
      return null;
    }
    throw error;
  }
}

/** Starts a release unless the newest one has the same contents or just failed on this commit. */
function releaseIfNeeded(branch, head) {
  const source = buildSource(branch, head);
  const tag = newestTag(branch, releasedTags());
  if (tag) {
    git("fetch", "--quiet", "--no-tags", "--filter=blob:none", "origin", `refs/tags/${tag}`);
    const format = "--format=%(trailers:key=Built-from,valueonly)";
    if (git("log", "-1", format, "FETCH_HEAD") === source) {
      console.log(`${branch}: no release needed`);
      return;
    }
  }
  const filter = ["--workflow", "fork-release.yml", "--branch", branch, "--limit", "1"];
  const [run] = JSON.parse(gh("run", "list", ...filter, "--json", "headSha,createdAt,conclusion"));
  if (
    run?.headSha === head &&
    run.conclusion !== "success" &&
    Date.now() - Date.parse(run.createdAt) < RELEASE_RETRY_MILLISECONDS
  ) {
    console.log(`${branch}: a release is running or failed recently`);
    return;
  }
  console.log(`${branch}: starting a release of ${source}`);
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

const stable = git("rev-parse", "refs/remotes/origin/stable");
const newestStable = newestTag("stable", published);
const officialStable = upstreamRef(newestStable);
const stableHead = syncBranch("stable", stable, [
  {
    label: newestStable,
    run: () =>
      isAncestor(officialStable, stable)
        ? stable
        : (mergeThroughNightly(stable, officialStable, newestStable) ??
          merge(stable, officialStable, newestStable)),
  },
]);

const nightly = git("rev-parse", NIGHTLY_REF);
const nightlyHead = syncBranch("nightly", nightly, [
  ...nightliesToTry(baseTag("nightly", nightly), published, now).map((tag) => ({
    label: tag,
    run: () => merge(merge(nightly, upstreamRef(tag), tag), stableHead, "stable"),
  })),
  { label: "`stable`", run: () => merge(nightly, stableHead, "stable") },
]);

releaseIfNeeded("stable", stableHead);
releaseIfNeeded("nightly", nightlyHead);
