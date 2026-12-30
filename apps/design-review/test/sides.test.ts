// sides.test.ts: before and after line up: a replaced line sits beside its
// replacement, extra lines stand alone on their side, unchanged stretches
// fold into gaps with their count, and a line keeps its place across edits.

import { describe, expect, it } from "vitest";
import { applyFindings } from "../review/apply.js";
import { around, linesOf, mapLine, sideBySide, type Row } from "../review/sides.js";
import { CARD, sampleAnchored } from "./sample-review.js";

const lines = (n: number, from = 1) => Array.from({ length: n }, (_, i) => `line ${from + i}`).join("\n") + "\n";
const kinds = (rows: Row[]) => rows.map((r) => r.kind);

describe("sideBySide", () => {
  it("is empty for the same text", () => {
    expect(sideBySide("a\n", "a\n")).toEqual([]);
  });

  it("pairs a changed line with its replacement, in three lines of context, and folds the rest", () => {
    const before = lines(20);
    const after = before.replace("line 10\n", "LINE 10\n");
    const rows = sideBySide(before, after);
    expect(kinds(rows)).toEqual(["gap", "same", "same", "same", "changed", "same", "same", "same", "gap"]);
    expect(rows[0]).toEqual({ kind: "gap", lines: 6 });
    expect(rows[4]).toEqual({ kind: "changed", left: { n: 10, text: "line 10" }, right: { n: 10, text: "LINE 10" } });
    expect(rows[8]).toEqual({ kind: "gap", lines: 7 });
  });

  it("puts extra removed and added lines on their own side, numbered in their own text", () => {
    const rows = sideBySide("a\nb\nc\nd\n", "a\nB\nx\ny\nd\n");
    expect(rows).toEqual([
      { kind: "same", left: { n: 1, text: "a" }, right: { n: 1, text: "a" } },
      { kind: "changed", left: { n: 2, text: "b" }, right: { n: 2, text: "B" } },
      { kind: "changed", left: { n: 3, text: "c" }, right: { n: 3, text: "x" } },
      { kind: "added", right: { n: 4, text: "y" } },
      { kind: "same", left: { n: 4, text: "d" }, right: { n: 5, text: "d" } },
    ]);
    expect(kinds(sideBySide("a\nb\nc\n", "a\nc\n"))).toEqual(["same", "removed", "same"]);
  });

  it("shows the rebuilt button as the import added and the button's ten lines replaced", () => {
    const { review, sources } = sampleAnchored();
    const after = applyFindings(sources, review.findings, new Set(["dismiss-button"])).files[CARD]!;
    const rows = sideBySide(sources[CARD]!, after);
    const added = rows.filter((r) => r.kind === "added").map((r) => (r.kind === "added" ? r.right.text : ""));
    expect(added).toContain('import { Button } from "./Button";');
    const changed = rows.filter((r) => r.kind === "changed");
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ left: { n: 18, text: "      <button" }, right: { text: "      <Button>Dismiss</Button>" } });
    expect(rows.filter((r) => r.kind === "removed")).toHaveLength(9);
  });

  it("ignores the marker diff writes for a text without a final newline", () => {
    expect(sideBySide("a\nb", "a\nc")).toEqual([
      { kind: "same", left: { n: 1, text: "a" }, right: { n: 1, text: "a" } },
      { kind: "changed", left: { n: 2, text: "b" }, right: { n: 2, text: "c" } },
    ]);
  });
});

describe("around", () => {
  it("shows a finding's lines with context, the same on both sides", () => {
    const rows = around(lines(20), 6, 6);
    expect(kinds(rows)).toEqual(["gap", "same", "same", "same", "same", "same", "same", "same", "gap"]);
    expect(rows[1]).toMatchObject({ left: { n: 3 } });
    expect(rows[7]).toMatchObject({ left: { n: 9 } });
  });

  it("stops at the text's ends", () => {
    expect(kinds(around(lines(3), 1, 3))).toEqual(["same", "same", "same"]);
  });
});

describe("mapLine and linesOf", () => {
  it("moves a line down by what was added above it, and keeps one above the change", () => {
    const before = lines(10);
    const after = "new 1\nnew 2\n" + before;
    expect(mapLine(before, after, 5)).toBe(7);
    const changedBelow = before.replace("line 8\n", "x\ny\n");
    expect(mapLine(before, changedBelow, 5)).toBe(5);
    expect(mapLine(before, changedBelow, 9)).toBe(10);
  });

  it("splits without the empty line a final newline leaves", () => {
    expect(linesOf("a\nb\n")).toEqual(["a", "b"]);
    expect(linesOf("a\nb")).toEqual(["a", "b"]);
  });
});
