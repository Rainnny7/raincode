/**
 * Merges translation files one message at a time. Both sides add messages next to each other all
 * the time, which git reports as a conflict even though the messages have nothing to do with
 * each other.
 * @author Braydon (Rainnny)
 */
const CATALOG = /(?:^|\/)i18n\/translations\/[^/]+\.json$/;
const ENTRY_START = /^ {2}"((?:[^"\\]|\\.)+)":/;
// Newer official versions format these files 320 wide. Older ones never put a list past 100.
const WIDE = 320;
const WIDE_LIST = /^ {2}"(?:[^"\\]|\\.)+": [[{].{80,}[\]}],?$/m;
// The formatter counts these as two columns.
const DOUBLE_WIDTH =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/g;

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

const childrenOf = (value) => (value && typeof value === "object" ? Object.values(value) : []);

/** Lists of only lists, or of only objects, always wrap once each of them holds several values. */
const alwaysWraps = (value) =>
  (Array.isArray(value) &&
    value.length > 1 &&
    value.every(
      (item) => childrenOf(item).length > 1 && Array.isArray(item) === Array.isArray(value[0]),
    )) ||
  childrenOf(value).some(alwaysWraps);

/** Writes a JSON value the way the formatter does: on one line if it fits, else one item per line. */
function print(value, column, indent) {
  if (childrenOf(value).length === 0) {
    return JSON.stringify(value);
  }
  const isArray = Array.isArray(value);
  const items = Object.entries(value).map(([key, item]) => [
    isArray ? "" : `${JSON.stringify(key)}: `,
    item,
  ]);
  if (!alwaysWraps(value)) {
    const content = items.map(([label, item]) => label + print(item, -Infinity, 0)).join(", ");
    const line = isArray ? `[${content}]` : `{ ${content} }`;
    if (column + line.length + (line.match(DOUBLE_WIDTH)?.length ?? 0) <= WIDE) {
      return line;
    }
  }
  const inner = " ".repeat(indent + 2);
  const lines = items.map(([label, item], position) => {
    const comma = position < items.length - 1 ? 1 : 0;
    return inner + label + print(item, inner.length + label.length + comma, indent + 2);
  });
  const [open, close] = isArray ? "[]" : "{}";
  return `${open}\n${lines.join(",\n")}\n${" ".repeat(indent)}${close}`;
}

/**
 * Rewrites a file in the new formatting when it, or `previous`, already uses that. `stable` stays on
 * the old one until its official release changes, and the release check rejects a mix.
 */
export function formatCatalog(text, previous = "") {
  if (!WIDE_LIST.test(text) && !WIDE_LIST.test(previous)) {
    return text;
  }
  const entries = [...readEntries(text)].map(([key, entry]) => {
    const label = `  "${key}": `;
    const [value] = Object.values(JSON.parse(`{${entry}}`));
    return label + print(value, label.length + 1, 2);
  });
  return `{\n${entries.join(",\n")}\n}\n`;
}
