// apply.ts: applying a review's findings to the code, on the page, from the
// agent's own exact edits. Pure functions, shared by the page, the server and
// the tests, so what the page shows is what the tests prove.
//
// The agent's word is checked, not trusted: a finding is applicable only when
// each of its edits, made in order on the files as they were reviewed, finds
// its old text exactly once (`anchorOf`). Applying replays the chosen findings
// onto the original text, most severe first and then in the review's order,
// as design-enforce works ("Work most severe first"), so the result never
// depends on the order a person clicked in, and Undo is replaying without the
// finding. A chosen finding whose text an earlier one took away is named as a
// conflict and left out, never forced.

import type { Finding, Review } from "../contract/review.js";
import { severities } from "../contract/review.js";

/** The files the review cites, by path relative to the repository's root, as they are at the reviewed commit. */
export type Sources = Readonly<Record<string, string>>;

/** Whether a finding's edits match the code they were written for. */
export type Anchor = { readonly ok: true } | { readonly ok: false; readonly problem: string };

/** How often `needle` occurs in `text`, overlaps not counted. */
export function occurrences(text: string, needle: string): number {
  if (needle === "") return 0;
  let count = 0;
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) count += 1;
  return count;
}

/** Makes one finding's edits on `files` in order; the new files, or why an edit does not apply. */
function editsOnto(files: Sources, finding: Finding): { files: Sources } | { problem: string } {
  const next: Record<string, string> = { ...files };
  for (const [i, edit] of (finding.edits ?? []).entries()) {
    const text = next[edit.file];
    const which = (finding.edits?.length ?? 0) > 1 ? `edit ${i + 1}` : "its edit";
    if (text === undefined) return { problem: `${which} names ${edit.file}, which is not in the repository` };
    const found = occurrences(text, edit.oldText);
    if (found === 0) return { problem: `${which}'s old text is not in ${edit.file}` };
    if (found > 1) return { problem: `${which}'s old text occurs ${found} times in ${edit.file}, not once` };
    next[edit.file] = text.replace(edit.oldText, () => edit.newText);
  }
  return { files: next };
}

/** Whether a finding can be applied to the files as reviewed. A decide finding has no edits and is never applied. */
export function anchorOf(sources: Sources, finding: Finding): Anchor {
  if (finding.action === "decide") return { ok: false, problem: "the fix is the designer's decision" };
  const result = editsOnto(sources, finding);
  return "problem" in result ? { ok: false, problem: result.problem } : { ok: true };
}

/** Every finding's anchor, by id. */
export function anchorsOf(sources: Sources, review: Review): Record<string, Anchor> {
  return Object.fromEntries(review.findings.map((f) => [f.id, anchorOf(sources, f)]));
}

/** The findings in the order they are applied: most severe first, then the review's own order. */
export function applyOrder(findings: readonly Finding[]): Finding[] {
  const rank = (f: Finding) => severities.indexOf(f.severity);
  return findings.map((f, i) => ({ f, i })).sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i).map(({ f }) => f);
}

export interface Applied {
  /** Every source file, with the applied findings' edits made. */
  readonly files: Sources;
  /** The chosen findings that were applied, in the order they were. */
  readonly applied: readonly string[];
  /** The chosen findings that were not, and why: a decide finding, an edit that does not match, a conflict. */
  readonly notApplied: ReadonlyArray<{ readonly id: string; readonly why: string }>;
}

/** Replays the chosen findings' edits onto the original sources (module header). */
export function applyFindings(sources: Sources, findings: readonly Finding[], chosen: ReadonlySet<string>): Applied {
  let files: Sources = sources;
  const applied: string[] = [];
  const notApplied: { id: string; why: string }[] = [];
  for (const finding of applyOrder(findings)) {
    if (!chosen.has(finding.id)) continue;
    const anchor = anchorOf(sources, finding);
    if (!anchor.ok) {
      notApplied.push({ id: finding.id, why: anchor.problem });
      continue;
    }
    const result = editsOnto(files, finding);
    if ("problem" in result) {
      notApplied.push({ id: finding.id, why: `it conflicts with a finding applied before it: ${result.problem}` });
      continue;
    }
    files = result.files;
    applied.push(finding.id);
  }
  return { files, applied, notApplied };
}

/** What Apply all chooses: every applicable finding but a rebuilt component, and the rebuilt ones it leaves. */
export function applyAllChoice(review: Review, anchors: Readonly<Record<string, Anchor>>): { ids: string[]; leftForDesigner: string[] } {
  const ids: string[] = [];
  const leftForDesigner: string[] = [];
  for (const finding of review.findings) {
    if (finding.action !== "apply" || anchors[finding.id]?.ok !== true) continue;
    // design-enforce: replacing a rebuilt component "rewrites markup and changes behaviour — never do
    // that without explicit approval for that specific finding". Only its own Apply takes it.
    if (finding.class === "reinvented-component") leftForDesigner.push(finding.id);
    else ids.push(finding.id);
  }
  return { ids, leftForDesigner };
}

/** The files a set of applied findings changed, with their text before and after, in path order. */
export function changedFiles(sources: Sources, files: Sources): Array<{ path: string; before: string; after: string }> {
  return Object.keys(files)
    .sort()
    .filter((path) => files[path] !== sources[path])
    .map((path) => ({ path, before: sources[path] ?? "", after: files[path] ?? "" }));
}
