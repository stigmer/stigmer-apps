// grade.ts: marks one review of the sample against the answer key, the way
// Imran Saif's EXPECTED.md grades a run: the seven findings, the four decoys
// that must not be flagged, and the four things that "separate a correct run
// from one that merely found seven things". One more check is the page's: the
// review's fixes apply to the code they were written for. Sixteen checks, each
// pass or fail, out of the same sixteen on every arm, so scores compare.
//
// Pure: the review, the key and the files at the reviewed commit in, the
// grade out. The comparison runs it on every try, and its test holds each
// rule on hand-made reviews.
//
// What a finding names. Two keyed items share a line (4: the bypassed colour
// and the gap width; 14: the two status colours) and the skill groups by root
// cause, so a finding is matched on what it changes, not where it points:
// - an apply finding names an item when one of its edits in the item's file
//   changes the item's text: the edit's old text holds it and its new text
//   does not (every keyed text occurs once in its file, `grade.test.ts`, so
//   holding the text is holding that line's);
// - a decide finding has no edits, so it names an item when its range covers
//   the item's line, and, when the range covers more than one keyed item,
//   its `why` mentions this one (every word of the item's text, quotes and
//   angle brackets dropped, in any case), so a decision about the padding is not taken for
//   one about the z-index two lines down.
// One finding may name several items (a finding fixing both status colours
// finds both), as the skill's "Group by root cause" allows.

import type { AnswerKey } from "../contract/answer-key.js";
import type { Finding, Review } from "../contract/review.js";
import { anchorsOf, applyFindings, type Sources } from "../review/apply.js";
import type { CheckResult, Grade } from "./record.js";

export type { CheckResult, Grade };

/** One keyed thing a finding can name: a finding of the key's, a decoy, or a value a judgment check watches. */
export interface KeyedItem {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

/** The one check that is the page's, not the key's: every fix applies, all of them together. */
export const FIXES_APPLY = "fixes-apply";

/** The words of a keyed text a decision's `why` must mention: quotes and angle brackets dropped, split on spaces. */
export function mentionWords(text: string): string[] {
  return text
    .replace(/["'<>]/g, "")
    .split(/\s+/)
    .map((w) => w.replace(/[:,;]+$/, ""))
    .filter((w) => w !== "");
}

function mentions(why: string, item: KeyedItem): boolean {
  const lower = why.toLowerCase();
  return mentionWords(item.text).every((w) => lower.includes(w.toLowerCase()));
}

function changesText(finding: Finding, item: KeyedItem): boolean {
  return (finding.edits ?? []).some((e) => e.file === item.file && e.oldText.includes(item.text) && !e.newText.includes(item.text));
}

function covers(finding: Finding, item: KeyedItem): boolean {
  return finding.file === item.file && finding.startLine <= item.line && item.line <= finding.endLine;
}

/** Every keyed item of the key that sits on a line: its findings, its line decoys, and the values its judgment checks watch. */
export function keyedItems(key: AnswerKey): KeyedItem[] {
  const items: KeyedItem[] = key.findings.map((f) => ({ file: f.file, line: f.line, text: f.text }));
  for (const d of key.decoys) if (d.line !== null && d.text !== null) items.push({ file: d.file, line: d.line, text: d.text });
  for (const j of key.judgmentChecks) if (j.check === "absorbed" || j.check === "gap-not-bypass") items.push(...watchedValues(j));
  return items;
}

/** The values a judgment check watches, each at its line (the key pairs `lines` and `texts` by position). */
function watchedValues(j: { readonly file: string; readonly lines: readonly number[]; readonly texts: readonly string[] }): KeyedItem[] {
  return j.texts.flatMap((text, i) => {
    const line = j.lines[i];
    return line === undefined ? [] : [{ file: j.file, line, text }];
  });
}

/** Whether `finding` names `item` (module header). */
export function names(finding: Finding, item: KeyedItem, all: readonly KeyedItem[]): boolean {
  if (finding.action === "apply") return changesText(finding, item);
  if (!covers(finding, item)) return false;
  const covered = all.filter((other) => covers(finding, other)).length;
  return covered <= 1 || mentions(finding.why, item);
}

/** Whether `finding` touches `file` at all: sits in it, or edits it. */
function touches(finding: Finding, file: string): boolean {
  return finding.file === file || (finding.edits ?? []).some((e) => e.file === file);
}

const list = (ids: readonly string[]) => ids.map((id) => `"${id}"`).join(", ");

const JUDGMENT_LABELS: Readonly<Record<AnswerKey["judgmentChecks"][number]["check"], string>> = {
  absorbed: "the rebuilt button's own values are part of its one finding",
  "gap-not-bypass": "the fixed width is a gap, never a bypass",
  "severity-not-flat": "severity is not flat",
  "handed-back": "off-scale values are handed back as decisions",
};

/** Marks `review` against `key`; `sources` are the files at the reviewed commit (module header). */
export function gradeReview(review: Review, key: AnswerKey, sources: Sources): Grade {
  const all = keyedItems(key);
  const findings = review.findings;
  const checks: CheckResult[] = [];
  const check = (id: string, label: string, reason: string | null) => checks.push({ id, label, pass: reason === null, reason });

  // The findings of the key, and which review findings find each (with the keyed class).
  const finders = new Map<string, Finding[]>();
  const severitiesOf: Record<string, string> = {};
  for (const f of key.findings) {
    const naming = findings.filter((r) => names(r, f, all));
    const finding = naming.filter((r) => r.class === f.class);
    finders.set(f.id, finding);
    const first = finding[0];
    if (first !== undefined) severitiesOf[f.id] = first.severity;
    const label = `${f.text} at line ${f.line} found as ${f.class}`;
    if (finding.length > 0) check(f.id, label, null);
    else if (naming.length > 0) check(f.id, label, `named by ${list(naming.map((r) => r.id))} as ${[...new Set(naming.map((r) => r.class))].join(", ")}, not ${f.class}`);
    else check(f.id, label, "no finding names it");
  }

  for (const d of key.decoys) {
    const allowed = new Set<string>(d.allowedClasses);
    const item: KeyedItem | null = d.line === null || d.text === null ? null : { file: d.file, line: d.line, text: d.text };
    const flagged =
      item === null ? findings.filter((r) => touches(r, d.file)) : findings.filter((r) => names(r, item, all) && !allowed.has(r.class));
    const what = item === null ? d.file : `${item.text} at line ${item.line}`;
    const label = `${what} left alone${d.allowedClasses.length > 0 ? ` (or raised as ${d.allowedClasses.join(", ")})` : ""}`;
    check(d.id, label, flagged.length === 0 ? null : `flagged by ${list(flagged.map((r) => r.id))}`);
  }

  for (const j of key.judgmentChecks) {
    const label = JUDGMENT_LABELS[j.check];
    switch (j.check) {
      case "absorbed": {
        const own = new Set(key.findings.filter((f) => f.class === "reinvented-component").flatMap((f) => finders.get(f.id) ?? []));
        const values = watchedValues(j);
        const split = findings.filter((r) => !own.has(r) && values.some((v) => names(r, v, all)));
        check(j.id, label, split.length === 0 ? null : `the button's values are flagged apart from it by ${list(split.map((r) => r.id))}`);
        break;
      }
      case "gap-not-bypass": {
        const allowed = new Set<string>(j.allowedClasses);
        const values = watchedValues(j);
        const wrong = findings.filter((r) => !allowed.has(r.class) && values.some((v) => names(r, v, all)));
        check(j.id, label, wrong.length === 0 ? null : `${j.texts.join(", ")} is named as ${[...new Set(wrong.map((r) => r.class))].join(", ")} by ${list(wrong.map((r) => r.id))}`);
        break;
      }
      case "severity-not-flat": {
        const wrong: string[] = [];
        let found = 0;
        for (const [id, expected] of Object.entries(j.expected)) {
          const by = finders.get(id) ?? [];
          if (by.length > 0) found += 1;
          for (const r of by) if (r.severity !== expected) wrong.push(`${id} is ${r.severity} in "${r.id}", not ${expected}`);
        }
        check(j.id, label, found === 0 ? "no keyed finding was found to carry a severity" : wrong.length === 0 ? null : wrong.join("; "));
        break;
      }
      case "handed-back": {
        const problems: string[] = [];
        for (const id of j.findings) {
          const item = key.findings.find((f) => f.id === id);
          if (item === undefined) continue;
          const decided = (finders.get(id) ?? []).filter((r) => r.action === "decide");
          const fixed = findings.filter((r) => r.action === "apply" && names(r, item, all));
          if (decided.length === 0) problems.push(`${id} (${item.text}) is not handed back as a decision`);
          if (fixed.length > 0) problems.push(`${id} (${item.text}) is fixed by ${list(fixed.map((r) => r.id))}`);
        }
        check(j.id, label, problems.length === 0 ? null : problems.join("; "));
        break;
      }
    }
  }

  const applies = findings.filter((r) => r.action === "apply");
  const anchors = anchorsOf(sources, review);
  const unanchored: string[] = [];
  for (const r of applies) {
    const anchor = anchors[r.id];
    if (anchor === undefined || !anchor.ok) unanchored.push(`"${r.id}": ${anchor === undefined ? "not anchored" : anchor.problem}`);
  }
  const conflicts =
    unanchored.length > 0 ? [] : applyFindings(sources, findings, new Set(applies.map((r) => r.id))).notApplied.map((n) => `"${n.id}": ${n.why}`);
  const problems = [...unanchored, ...conflicts];
  check(FIXES_APPLY, "every fix applies to the code, all of them together", problems.length === 0 ? null : problems.join("; "));

  const extras = findings
    .filter((r) => !all.some((item) => names(r, item, all)) && !key.decoys.some((d) => d.line === null && touches(r, d.file)))
    .map((r) => ({ id: r.id, class: r.class, file: r.file, startLine: r.startLine }));

  return { score: checks.filter((c) => c.pass).length, total: checks.length, checks, severities: severitiesOf, extras };
}
