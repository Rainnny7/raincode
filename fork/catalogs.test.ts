/**
 * Checks that the sync keeps both sides' translations.
 * @author Braydon (Rainnny)
 */
import { describe, expect, it } from "vite-plus/test";

import { formatCatalog, mergeCatalog } from "./catalogs.mjs";

const file = (...entries: string[]) => `{\n${entries.join(",\n")}\n}\n`;

describe("mergeCatalog", () => {
  it("keeps messages both sides added in the same place", () => {
    const fork = file('  "a": "A"', '  "f": [\n    "F ",\n    ["n"]\n  ]', '  "b": "B"');
    const upstream = file('  "a": "A"', '  "u": [\n    "U ",\n    ["n"]\n  ]', '  "b": "B2"');
    expect(mergeCatalog(file('  "a": "A"', '  "b": "B"'), fork, upstream)).toBe(
      file(
        '  "a": "A"',
        '  "f": [\n    "F ",\n    ["n"]\n  ]',
        '  "u": [\n    "U ",\n    ["n"]\n  ]',
        '  "b": "B2"',
      ),
    );
  });

  it("keeps one side's changes and removals when the other left the message alone", () => {
    const base = file('  "a": "A"', '  "b": "B"', '  "c": "C"');
    const ours = file('  "a": "A2"', '  "b": "B"');
    const theirs = file('  "a": "A"', '  "c": "C"', '  "d": "D"');
    expect(mergeCatalog(base, ours, theirs)).toBe(file('  "a": "A2"', '  "d": "D"'));
  });

  it("leaves a message both sides changed differently to a person", () => {
    expect(mergeCatalog(file('  "a": "A"'), file('  "a": "1"'), file('  "a": "2"'))).toBeNull();
  });
});

describe("formatCatalog", () => {
  const long = "x".repeat(90);

  it("writes old wrapped messages the new way in a file that already uses it", () => {
    const wide = `  "a": ["${long}", ["n"]]`;
    const wrapped = '  "b": [\n    ["n"],\n    {\n      "one": "1"\n    }\n  ]';
    expect(formatCatalog(file(wide, wrapped))).toBe(file(wide, '  "b": [["n"], { "one": "1" }]'));
  });

  it("leaves a file in the old formatting alone", () => {
    const old = file(`  "a": [\n    "${long}",\n    ["n"]\n  ]`, `  "b": "${long}"`);
    expect(formatCatalog(old)).toBe(old);
    expect(formatCatalog(old, file(`  "a": ["${long}", ["n"]]`))).toBe(
      file(`  "a": ["${long}", ["n"]]`, `  "b": "${long}"`),
    );
  });
});
