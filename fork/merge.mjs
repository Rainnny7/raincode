/**
 * Merges commits for the sync without checking anything out.
 * @author Braydon (Rainnny)
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { formatCatalog, isCatalog, mergeCatalog } from "./catalogs.mjs";
import { git } from "./versions.mjs";

/** Two sides changed the same thing, so a person has to merge them. */
export class MergeConflict extends Error {}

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

const readBlob = (blob) => `${git("cat-file", "blob", blob)}\n`;

/**
 * Merges the translation files git could not, and fixes the formatting of the ones it could.
 * Returns the new tree and what is still left.
 */
function mergeCatalogs(commit, tree, conflicts) {
  const merged = [];
  const remaining = new Set();
  const write = (mode, path, text) => {
    const blob = NodeChildProcess.execFileSync("git", ["hash-object", "-w", "--stdin"], {
      encoding: "utf8",
      input: text,
    }).trim();
    merged.push(`${mode} ${blob}\t${path}\n`);
  };
  for (const [path, { mode, stages }] of conflicts) {
    const text =
      isCatalog(path) && Object.keys(stages).length === 3
        ? mergeCatalog(...stages.map(readBlob))
        : null;
    if (text === null) {
      remaining.add(path);
      continue;
    }
    write(mode, path, formatCatalog(text));
  }
  for (const line of git("diff-tree", "-r", "--diff-filter=M", commit, tree).split("\n")) {
    const [, mode, blob, path] = /^:\d+ (\d+) \w+ (\w+) M\t(.+)$/.exec(line) ?? [];
    if (!path || !isCatalog(path) || conflicts.has(path)) {
      continue;
    }
    const text = readBlob(blob);
    const formatted = formatCatalog(text);
    if (formatted !== text) {
      write(mode, path, formatted);
    }
  }
  if (merged.length === 0) {
    return { tree, remaining };
  }
  const directory = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "fork-sync-"));
  try {
    const options = {
      encoding: "utf8",
      env: { ...process.env, GIT_INDEX_FILE: NodePath.join(directory, "index") },
    };
    NodeChildProcess.execFileSync("git", ["read-tree", tree], options);
    NodeChildProcess.execFileSync("git", ["update-index", "--index-info"], {
      ...options,
      input: merged.join(""),
    });
    const written = NodeChildProcess.execFileSync("git", ["write-tree"], options).trim();
    return { tree: written, remaining };
  } finally {
    NodeFS.rmSync(directory, { recursive: true });
  }
}

/** Merges without touching the working tree and returns the resulting commit. */
export function merge(commit, other, label) {
  if (isAncestor(other, commit)) {
    return commit;
  }
  const result = NodeChildProcess.spawnSync(
    "git",
    ["merge-tree", "--write-tree", "--no-messages", commit, other],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`git merge-tree failed: ${result.stderr}`);
  }
  const [conflictedTree, ...entries] = result.stdout.trim().split("\n");
  const conflicts = new Map();
  for (const entry of entries) {
    const [, mode, blob, stage, path] = /^(\d+) (\w+) (\d)\t(.+)$/.exec(entry);
    const conflict = conflicts.get(path) ?? { mode, stages: [] };
    conflict.stages[Number(stage) - 1] = blob;
    conflicts.set(path, conflict);
  }
  const { tree, remaining } = mergeCatalogs(commit, conflictedTree, conflicts);
  if (remaining.size > 0) {
    throw new MergeConflict(
      `could not merge ${label}. These files conflict:\n\n${[...remaining].map((file) => `- \`${file}\``).join("\n")}`,
    );
  }
  return git("commit-tree", tree, "-p", commit, "-p", other, "-m", `Sync ${label}`);
}
