/**
 * Works out what the release workflow is about to build and writes it to GITHUB_OUTPUT.
 *
 * Usage: node fork/release-info.mjs <stable|nightly>
 *
 * @author Braydon (Rainnny)
 */
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import {
  UPSTREAM_REPOSITORY,
  baseTag,
  fetchUpstreamTags,
  git,
  nextTag,
  releasedTags,
  upstreamRef,
} from "./versions.mjs";

const ROOT = NodePath.resolve(import.meta.dirname, "..");
const channel = process.argv[2];
if (channel !== "stable" && channel !== "nightly") {
  throw new Error("Pass stable or nightly.");
}

fetchUpstreamTags();
const base = baseTag(channel, "HEAD");
const tag = nextTag(channel, base, releasedTags());

// The app refuses to switch to a build whose database is older than the one it already upgraded.
const databaseMigration = Math.max(
  ...NodeFS.readdirSync(NodePath.join(ROOT, "apps/server/src/persistence/Migrations"))
    .map((name) => /^(\d+)_\w+\.ts$/.exec(name)?.[1])
    .filter(Boolean)
    .map(Number),
);

// The same public sign-in values the official builds carry, so T3 Connect keeps working.
const publicConfig = NodeFS.readFileSync(NodePath.join(ROOT, ".env.example"), "utf8");
const readPublicConfig = (name) => {
  const value = new RegExp(`^${name}=(.+)$`, "m").exec(publicConfig)?.[1];
  if (!value) {
    throw new Error(`.env.example no longer sets ${name}.`);
  }
  return value;
};

const changes = git(
  "log",
  "--no-merges",
  "--format=- %s",
  `${upstreamRef(base)}..HEAD`,
  "--",
  ".",
  ":(exclude)fork",
  ":(exclude).github",
);
const notes = [
  `Unofficial build of [T3 Code ${base}](https://github.com/${UPSTREAM_REPOSITORY}/releases/tag/${base}), not affiliated with T3 Tools.`,
  `Changes in this fork:\n\n${changes || "None."}`,
].join("\n\n");

const outputs = {
  tag,
  version: tag.slice(1),
  database_migration: databaseMigration,
  clerk_publishable_key: readPublicConfig("T3CODE_CLERK_PUBLISHABLE_KEY"),
  clerk_jwt_template: readPublicConfig("T3CODE_CLERK_JWT_TEMPLATE"),
  clerk_cli_oauth_client_id: readPublicConfig("T3CODE_CLERK_CLI_OAUTH_CLIENT_ID"),
  relay_url: readPublicConfig("T3CODE_RELAY_URL"),
  notes,
};
for (const [name, value] of Object.entries(outputs)) {
  const delimiter = `END_${crypto.randomUUID()}`;
  NodeFS.appendFileSync(
    process.env.GITHUB_OUTPUT,
    `${name}<<${delimiter}\n${value}\n${delimiter}\n`,
  );
}
console.log(`Building ${tag} from ${base}.`);
