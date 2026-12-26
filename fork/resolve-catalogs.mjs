/**
 * Resolves the translation files that conflict in a merge or cherry-pick, the way the sync does.
 * @author Braydon (Rainnny)
 */
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { formatCatalog, isCatalog, mergeCatalog } from "./catalogs.mjs";
import { git } from "./versions.mjs";

const root = git("rev-parse", "--show-toplevel");
const conflicts = git("-C", root, "diff", "--name-only", "--diff-filter=U").split("\n");
for (const path of conflicts.filter(isCatalog)) {
  const [base, ours, theirs] = [1, 2, 3].map((stage) => `${git("show", `:${stage}:${path}`)}\n`);
  const merged = mergeCatalog(base, ours, theirs);
  if (merged === null) {
    console.log(`${path}: both sides changed the same message, so fix this one by hand.`);
    continue;
  }
  NodeFS.writeFileSync(NodePath.join(root, path), formatCatalog(merged, ours));
  git("-C", root, "add", path);
  console.log(`${path}: resolved`);
}
