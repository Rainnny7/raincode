/**
 * Adds the pull requests in pulls.json to a branch: node fork/add-pulls.mjs <channel> [commit]
 * Only prints which ones fit, unless the release workflow passes `--build`.
 * @author Braydon (Rainnny)
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeUtil from "node:util";

import { gh, writeOutputs } from "./github.mjs";
import { addPulls, buildSource, findBroken, isIncluded, readPulls } from "./pulls.mjs";
import { fetchUpstreamTags, git, UPSTREAM_REPOSITORY } from "./versions.mjs";

// The app/ tests cover the desktop files the fork changes.
const CHECKS = [["install"], ["run", "check"], ["test", "run", "fork/", "apps/desktop/src/app"]];
const SHOWN_OUTPUT_LINES = 40;
const SHOWN_OUTPUT_LENGTH = 4000;

const build = process.argv.includes("--build");
const [channel, target = "HEAD"] = process.argv
  .slice(2)
  .filter((argument) => !argument.startsWith("--"));
if (channel !== "stable" && channel !== "nightly") {
  throw new Error("Pass stable or nightly.");
}

/** Asks GitHub what became of a pull request. An outage must not stop a build. */
function officialState({ number }) {
  try {
    const fields = "{state, merged, merge_commit_sha}";
    return JSON.parse(gh("api", `repos/${UPSTREAM_REPOSITORY}/pulls/${number}`, "--jq", fields));
  } catch {
    return { state: "unknown", merged: false };
  }
}

/** Checks out a commit, runs the checks and returns the end of the output when one fails. */
function check(commit) {
  git("checkout", "--quiet", "--force", "--detach", commit);
  git("clean", "--quiet", "--force", "-d");
  for (const command of CHECKS) {
    console.log(`::group::vp ${command.join(" ")}`);
    const { status, error, output } = NodeChildProcess.spawnSync("vp", command, {
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    });
    if (error) {
      throw error;
    }
    const text = NodeUtil.stripVTControlCharacters(`${output[1]}${output[2]}`).trim();
    console.log(`${text}\n::endgroup::`);
    if (status !== 0) {
      return text.split("\n").slice(-SHOWN_OUTPUT_LINES).join("\n").slice(-SHOWN_OUTPUT_LENGTH);
    }
  }
  return null;
}

function describeReason({ files, missing, noBranch, output }) {
  if (files) {
    return `It conflicts in:\n\n${files.map((file) => `- \`${file}\``).join("\n")}`;
  }
  if (missing) {
    return `It needs ${missing}, which is not in the build.`;
  }
  if (noBranch) {
    return "Its `pr/` branch does not exist.";
  }
  return `It fails the checks:\n\n\`\`\`\n${output}\n\`\`\``;
}

function describeState({ state, merged }) {
  if (merged) {
    return "Merged officially. It comes back by itself with the next official release that has it.";
  }
  return state === "closed"
    ? "Closed officially without being merged, so removing it is an option too."
    : `Officially ${state}.`;
}

// GitHub notifies a pull request about every direct link to it. This address avoids that.
const linkTo = ({ number }) =>
  `[${number}](https://redirect.github.com/${UPSTREAM_REPOSITORY}/pull/${number})`;
const listPulls = (pulls) => pulls.map((pull) => `- ${pull.title} (${linkTo(pull)})`).join("\n");

fetchUpstreamTags();
const source = git("rev-parse", `${target}^{commit}`);
const pulls = readPulls(channel, source);
const states = new Map(pulls.map((pull) => [pull.number, officialState(pull)]));
const official = pulls.filter((pull) => isIncluded(source, states.get(pull.number)));
const included = official.map((pull) => pull.number);
const candidates = pulls.filter((pull) => !official.includes(pull));

let result = addPulls(source, candidates, included);
let broken = [];
if (build) {
  const fitting = candidates.filter((pull) => !result.leftOut.some((entry) => entry.pull === pull));
  const conflicting = result.leftOut;
  broken = findBroken(fitting, (kept) => {
    result = addPulls(source, kept, included);
    return check(result.commit);
  });
  broken.push(...conflicting);
}
const leftOut = [...broken, ...result.leftOut];
const added = candidates.filter((pull) => !leftOut.some((entry) => entry.pull === pull));

const report = leftOut
  .map(({ pull, reason }) =>
    [
      `### ${pull.title} (${linkTo(pull)})`,
      describeReason(reason),
      describeState(states.get(pull.number)),
    ].join("\n\n"),
  )
  .join("\n\n");
console.log(`Already official:\n${listPulls(official) || "None."}\n`);
console.log(`Added:\n${listPulls(added) || "None."}\n`);
console.log(`Left out:\n${report || "None."}\n`);
console.log(`Combined commit: ${result.commit}`);

if (build) {
  writeOutputs({
    source,
    built_from: buildSource(channel, source),
    left_out: report,
    notes: [
      added.length > 0 && `Official pull requests added early:\n\n${listPulls(added)}`,
      leftOut.length > 0 &&
        `Left out for now, because they do not fit this version:\n\n${listPulls(leftOut.map(({ pull }) => pull))}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  });
}
