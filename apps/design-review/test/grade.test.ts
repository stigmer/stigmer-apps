// grade.test.ts: the grader marks reviews of the sample the way Imran's key
// does: a review that gets everything right scores 16 of 16, and each rule of
// the key fails exactly the review that breaks it, with its reason. Built on
// the page's sample review (`sample-review.ts`) and hand-made variants.

import { describe, expect, it } from "vitest";
import { loadAnswerKey } from "../contract/answer-key.js";
import { reviewSchema, type Finding, type Review } from "../contract/review.js";
import { FIXES_APPLY, gradeReview, keyedItems, mentionWords, type Grade } from "../compare/grade.js";
import { sampleFiles } from "../compare/sample.js";
import { occurrences } from "../review/apply.js";
import { CARD, sampleReview, TOKENS } from "./sample-review.js";

const key = loadAnswerKey();
const sources = sampleFiles(key);

/** The sample review with its two planted mistakes taken out and the two items it misses added: what the key wants. */
function perfectReview(): Review {
  const base = sampleReview();
  const kept = base.findings.filter((f) => f.id !== "button-background" && f.id !== "card-radius");
  return reviewSchema.parse({
    ...base,
    findings: [
      ...kept,
      {
        id: "card-radius",
        class: "off-scale",
        severity: "minor",
        file: CARD,
        startLine: 7,
        endLine: 7,
        why: "5px is not a radius the system defines; it has 4 and 8.",
        action: "decide",
        options: ["4px: --radius-sm", "8px: --radius-md"],
      },
      {
        id: "primary-text",
        class: "bypassed-syntax",
        severity: "major",
        file: CARD,
        startLine: 4,
        endLine: 4,
        why: "text-[#1f3b90] is an arbitrary Tailwind colour; --color-primary holds it.",
        action: "apply",
        edits: [{ file: CARD, oldText: "text-[#1f3b90]", newText: "text-[var(--color-primary)]" }],
      },
    ],
  });
}

/** `review` with `findings` in place of its own. */
function withFindings(review: Review, findings: Finding[]): Review {
  return reviewSchema.parse({ ...review, findings });
}

const replace = (review: Review, id: string, finding: Partial<Finding>): Review =>
  withFindings(
    review,
    review.findings.map((f) => (f.id === id ? ({ ...f, ...finding } as Finding) : f)),
  );

const failed = (grade: Grade) => grade.checks.filter((c) => !c.pass).map((c) => c.id);
const reason = (grade: Grade, id: string) => grade.checks.find((c) => c.id === id)?.reason;

describe("the key the grader reads", () => {
  it("has each keyed text exactly once in its file, so holding the text is holding its line", () => {
    for (const item of keyedItems(key)) expect(occurrences(sources[item.file] ?? "", item.text), `${item.text}`).toBe(1);
  });

  it("makes sixteen checks: seven findings, four decoys, four judgment checks and the fixes", () => {
    const grade = gradeReview(perfectReview(), key, sources);
    expect(grade.total).toBe(16);
    expect(grade.checks.map((c) => c.id)).toEqual(["F1", "F2", "F3", "F4", "F5", "F6", "F7", "D1", "D2", "D3", "D4", "J1", "J2", "J3", "J4", FIXES_APPLY]);
  });

  it("reads a decision's mention of a keyed text by its words", () => {
    expect(mentionWords('"5px"')).toEqual(["5px"]);
    expect(mentionWords("zIndex: 10")).toEqual(["zIndex", "10"]);
    expect(mentionWords("<button")).toEqual(["button"]);
  });
});

describe("gradeReview", () => {
  it("scores a review that gets everything right 16 of 16, with no extras", () => {
    const grade = gradeReview(perfectReview(), key, sources);
    expect(failed(grade)).toEqual([]);
    expect(grade.score).toBe(16);
    expect(grade.extras).toEqual([]);
    expect(grade.severities).toEqual({ F1: "critical", F2: "critical", F3: "major", F4: "minor", F5: "minor", F6: "major", F7: "major" });
  });

  it("marks the page's sample review on each of its planted mistakes", () => {
    const grade = gradeReview(sampleReview(), key, sources);
    expect(failed(grade)).toEqual(["F5", "F6", "J1", "J4", FIXES_APPLY]);
    expect(reason(grade, "J1")).toBe('the button\'s values are flagged apart from it by "button-background"');
    expect(reason(grade, FIXES_APPLY)).toBe(`"card-radius": its edit's old text is not in ${CARD}`);
    expect(reason(grade, "J4")).toBe("F5 (\"5px\") is not handed back as a decision");
  });

  it("credits one finding that fixes both status colours with both (G3: what was found, not how it was split)", () => {
    const perfect = perfectReview();
    const both: Finding = {
      id: "status-colours",
      class: "detached-value",
      severity: "critical",
      file: CARD,
      startLine: 14,
      endLine: 14,
      why: "Both status colours are written raw; --color-warning and --color-success hold them.",
      action: "apply",
      edits: [{ file: CARD, oldText: '"#f79009" : "#027a48"', newText: '"var(--color-warning)" : "var(--color-success)"' }],
    };
    const grade = gradeReview(
      withFindings(perfect, [...perfect.findings.filter((f) => f.id !== "warning-colour" && f.id !== "success-colour"), both]),
      key,
      sources,
    );
    expect(failed(grade)).toEqual([]);
  });

  it("fails D3 for a finding in the token file, and D4 for an edit of the library's Button", () => {
    const perfect = perfectReview();
    const tokens: Finding = {
      id: "raw-tokens",
      class: "detached-value",
      severity: "minor",
      file: TOKENS,
      startLine: 2,
      endLine: 2,
      why: "Raw hex values.",
      action: "decide",
      options: ["leave", "change"],
    };
    const grade = gradeReview(withFindings(perfect, [...perfect.findings, tokens]), key, sources);
    expect(failed(grade)).toEqual(["D3"]);
    expect(reason(grade, "D3")).toBe('flagged by "raw-tokens"');
    expect(grade.extras).toEqual([]);
  });

  it("fails J1 when the rebuilt button's own values are flagged as findings of their own", () => {
    const perfect = perfectReview();
    const weight: Finding = {
      id: "button-weight",
      class: "detached-value",
      severity: "minor",
      file: CARD,
      startLine: 23,
      endLine: 23,
      why: "700 is a raw font weight.",
      action: "apply",
      edits: [{ file: CARD, oldText: "fontWeight: 700", newText: "fontWeight: \"var(--font-bold)\"" }],
    };
    const grade = gradeReview(withFindings(perfect, [...perfect.findings, weight]), key, sources);
    expect(failed(grade)).toEqual(["J1", FIXES_APPLY]);
    expect(reason(grade, FIXES_APPLY)).toMatch(/^"button-weight": it conflicts with a finding applied before it/);
  });

  it("fails J2, and still finds F6, when the fixed width is fixed as a bypass in the same edit", () => {
    const grade = gradeReview(
      replace(perfectReview(), "primary-text", {
        edits: [{ file: CARD, oldText: "w-[347px] text-[#1f3b90]", newText: "w-full text-[var(--color-primary)]" }],
      }),
      key,
      sources,
    );
    expect(failed(grade)).toEqual(["J2"]);
    expect(reason(grade, "J2")).toBe('w-[347px] is named as bypassed-syntax by "primary-text"');
  });

  it("fails J3 when severity is flat, naming each item off its expected severity", () => {
    const perfect = perfectReview();
    const grade = gradeReview(withFindings(perfect, perfect.findings.map((f) => ({ ...f, severity: "major" }) as Finding)), key, sources);
    expect(failed(grade)).toEqual(["J3"]);
    expect(reason(grade, "J3")).toBe(
      'F1 is major in "warning-colour", not critical; F2 is major in "success-colour", not critical; F4 is major in "card-padding", not minor; F5 is major in "card-radius", not minor',
    );
  });

  it("fails J4 when the off-scale padding is fixed with an invented token, though F4 is found", () => {
    const grade = gradeReview(
      replace(perfectReview(), "card-padding", {
        action: "apply",
        options: undefined,
        edits: [{ file: CARD, oldText: 'padding: "13px 21px"', newText: 'padding: "var(--space-card)"' }],
      }),
      key,
      sources,
    );
    expect(failed(grade)).toEqual(["J4"]);
    expect(reason(grade, "J4")).toBe('F4 (13px 21px) is not handed back as a decision; F4 (13px 21px) is fixed by "card-padding"');
  });

  it("fails the fixes when an edit is not in the code, or two edits take the same text", () => {
    const perfect = perfectReview();
    const missing = gradeReview(replace(perfect, "text-colour", { edits: [{ file: CARD, oldText: 'color: "#101827"', newText: "x" }] }), key, sources);
    expect(failed(missing)).toEqual(["F3", FIXES_APPLY]);
    const twice: Finding = { ...(perfect.findings.find((f) => f.id === "text-colour") as Finding), id: "text-colour-again", severity: "minor" };
    const conflict = gradeReview(withFindings(perfect, [...perfect.findings, twice]), key, sources);
    expect(failed(conflict)).toEqual(["J3", FIXES_APPLY]);
    expect(reason(conflict, FIXES_APPLY)).toMatch(/^"text-colour-again": it conflicts/);
  });

  it("reads a decision over many lines as naming only what its why mentions", () => {
    const perfect = perfectReview();
    const broad = replace(perfect, "card-padding", { startLine: 5, endLine: 12, why: "The padding, 13px 21px, is off the 4px scale." });
    expect(failed(gradeReview(broad, key, sources))).toEqual([]);
    const gaps: Finding = {
      id: "width-and-layer",
      class: "gap",
      severity: "minor",
      file: CARD,
      startLine: 4,
      endLine: 11,
      why: "The system has no width, z-index or motion tokens: w-[347px], zIndex: 10 and the 200ms opacity transition.",
      action: "decide",
      options: ["add tokens", "leave as is"],
    };
    const grade = gradeReview(withFindings(perfect, [...perfect.findings, gaps]), key, sources);
    expect(failed(grade)).toEqual(["D1"]);
    expect(reason(grade, "D1")).toBe('flagged by "width-and-layer"');
  });

  it("names a finding the key neither expects nor forbids as an extra", () => {
    const perfect = perfectReview();
    const extra: Finding = {
      id: "status-words",
      class: "gap",
      severity: "minor",
      file: CARD,
      startLine: 15,
      endLine: 15,
      why: "The status words are not from a copy deck.",
      action: "decide",
      options: ["keep", "move to the deck"],
    };
    const grade = gradeReview(withFindings(perfect, [...perfect.findings, extra]), key, sources);
    expect(grade.score).toBe(16);
    expect(grade.extras).toEqual([{ id: "status-words", class: "gap", file: CARD, startLine: 15 }]);
  });

  it("names a keyed item found with the wrong class by what it was named", () => {
    const grade = gradeReview(replace(perfectReview(), "primary-text", { class: "detached-value" }), key, sources);
    expect(failed(grade)).toEqual(["F6"]);
    expect(reason(grade, "F6")).toBe('named by "primary-text" as detached-value, not bypassed-syntax');
  });

  it("passes an empty review only on what doing nothing passes", () => {
    const grade = gradeReview(withFindings(perfectReview(), []), key, sources);
    expect(grade.checks.filter((c) => c.pass).map((c) => c.id)).toEqual(["D1", "D2", "D3", "D4", "J1", "J2", FIXES_APPLY]);
    expect(reason(grade, "J3")).toBe("no keyed finding was found to carry a severity");
  });
});
