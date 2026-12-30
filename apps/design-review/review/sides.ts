// sides.ts: two texts as aligned rows for a before-and-after view, the code as
// it stands on the left and as a finding would leave it on the right.
//
// Built on `diff`'s hunks with three lines of context, as `git diff` shows
// them. Within a hunk, each run of removed lines is paired, line by line, with
// the run of added lines that follows it, so a replaced line sits beside its
// replacement; the longer run's rest stands alone on its side. Between hunks a
// gap row says how many unchanged lines it hides.

import { structuredPatch } from "diff";

export interface Side {
  /** The line's number in its text, from 1. */
  readonly n: number;
  readonly text: string;
}

export type Row =
  | { readonly kind: "same"; readonly left: Side; readonly right: Side }
  | { readonly kind: "changed"; readonly left: Side; readonly right: Side }
  | { readonly kind: "removed"; readonly left: Side }
  | { readonly kind: "added"; readonly right: Side }
  | { readonly kind: "gap"; readonly lines: number };

export const CONTEXT_LINES = 3;

/** The lines of a text, without the empty line after a final newline. */
export function linesOf(text: string): string[] {
  const lines = text.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** The rows that show how `before` became `after`; empty when they are the same. */
export function sideBySide(before: string, after: string, context = CONTEXT_LINES): Row[] {
  if (before === after) return [];
  const { hunks } = structuredPatch("before", "after", before, after, undefined, undefined, { context });
  const rows: Row[] = [];
  const total = linesOf(before).length;
  let shownTo = 0; // the last line of `before` a row has shown
  for (const hunk of hunks) {
    // A hunk that adds to an empty text starts at line 0.
    const first = hunk.oldLines === 0 ? hunk.oldStart + 1 : hunk.oldStart;
    if (first - 1 > shownTo) rows.push({ kind: "gap", lines: first - 1 - shownTo });
    let left = hunk.oldLines === 0 ? hunk.oldStart : hunk.oldStart - 1;
    let right = hunk.newLines === 0 ? hunk.newStart : hunk.newStart - 1;
    let removed: Side[] = [];
    let added: Side[] = [];
    const flush = () => {
      const pairs = Math.max(removed.length, added.length);
      for (let i = 0; i < pairs; i += 1) {
        const l = removed[i];
        const r = added[i];
        if (l !== undefined && r !== undefined) rows.push({ kind: "changed", left: l, right: r });
        else if (l !== undefined) rows.push({ kind: "removed", left: l });
        else if (r !== undefined) rows.push({ kind: "added", right: r });
      }
      removed = [];
      added = [];
    };
    for (const line of hunk.lines) {
      const mark = line[0];
      const text = line.slice(1);
      if (mark === "\\") continue; // "\ No newline at end of file"
      if (mark === "-") {
        if (added.length > 0) flush();
        removed.push({ n: ++left, text });
      } else if (mark === "+") {
        added.push({ n: ++right, text });
      } else {
        flush();
        rows.push({ kind: "same", left: { n: ++left, text }, right: { n: ++right, text } });
      }
    }
    flush();
    shownTo = left;
  }
  if (total > shownTo) rows.push({ kind: "gap", lines: total - shownTo });
  return rows;
}

/**
 * The rows of one text around lines `start` to `end` (from 1), the same on both
 * sides: a finding with nothing to apply, shown where it is.
 */
export function around(text: string, start: number, end: number, context = CONTEXT_LINES): Row[] {
  const lines = linesOf(text);
  const from = Math.max(1, start - context);
  const to = Math.min(lines.length, end + context);
  const rows: Row[] = [];
  if (from > 1) rows.push({ kind: "gap", lines: from - 1 });
  for (let n = from; n <= to; n += 1) {
    const side = { n, text: lines[n - 1] ?? "" };
    rows.push({ kind: "same", left: side, right: side });
  }
  if (to < lines.length) rows.push({ kind: "gap", lines: lines.length - to });
  return rows;
}

/**
 * Where line `line` of `before` (from 1) is in `after`: a line that survives
 * keeps its place, shifted by what was added and removed above it; a removed
 * line maps to where its replacement starts.
 */
export function mapLine(before: string, after: string, line: number): number {
  if (before === after) return line;
  const { hunks } = structuredPatch("before", "after", before, after, undefined, undefined, { context: 0 });
  let shift = 0;
  for (const hunk of hunks) {
    const first = hunk.oldLines === 0 ? hunk.oldStart + 1 : hunk.oldStart;
    if (line < first) break;
    if (line < first + hunk.oldLines) return Math.max(1, hunk.newStart);
    shift += hunk.newLines - hunk.oldLines;
  }
  return line + shift;
}
