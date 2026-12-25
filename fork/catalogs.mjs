/**
 * Merges translation files one message at a time. Both sides add messages next to each other all
 * the time, which git reports as a conflict even though the messages have nothing to do with
 * each other.
 * @author Braydon (Rainnny)
 */
const CATALOG = /(?:^|\/)i18n\/translations\/[^/]+\.json$/;
const ENTRY_START = /^ {2}"((?:[^"\\]|\\.)+)":/;

/** Says whether a path is a translation file this module can merge. */
export function isCatalog(path) {
  return CATALOG.test(path);
}

/** Splits a file into its messages and keeps each one's formatting, so later diffs stay small. */
function readEntries(text) {
  const entries = new Map();
  let key;
  for (const line of text.trimEnd().split("\n").slice(1, -1)) {
    const start = ENTRY_START.exec(line);
    if (start) {
      key = start[1];
      entries.set(key, line);
    } else {
      entries.set(key, `${entries.get(key)}\n${line}`);
    }
  }
  for (const [id, entry] of entries) {
    entries.set(id, entry.replace(/,$/, ""));
  }
  return entries;
}

const sameMessage = (left, right) =>
  left === right ||
  JSON.stringify(JSON.parse(`{${left}}`)) === JSON.stringify(JSON.parse(`{${right}}`));

/**
 * Returns the merged file, or null when both sides changed the same message differently. The order
 * is `theirs`, and messages only `ours` added stay after the same neighbour.
 */
export function mergeCatalog(baseText, oursText, theirsText) {
  const base = readEntries(baseText);
  const ours = readEntries(oursText);
  const theirs = readEntries(theirsText);
  const addedAfter = new Map();
  let neighbour = null;
  for (const [key, entry] of ours) {
    const before = base.get(key);
    const other = theirs.get(key);
    if (other === undefined) {
      if (before === undefined) {
        addedAfter.set(neighbour, [...(addedAfter.get(neighbour) ?? []), entry]);
      }
      continue;
    }
    neighbour = key;
    if (sameMessage(entry, other) || (before && sameMessage(entry, before))) {
      continue;
    }
    if (!before || !sameMessage(other, before)) {
      return null;
    }
    theirs.set(key, entry);
  }
  const lines = [...(addedAfter.get(null) ?? [])];
  for (const [key, entry] of theirs) {
    if (ours.has(key) || !base.has(key)) {
      lines.push(entry, ...(addedAfter.get(key) ?? []));
    }
  }
  const merged = `{\n${lines.join(",\n")}\n}\n`;
  JSON.parse(merged);
  return merged;
}
