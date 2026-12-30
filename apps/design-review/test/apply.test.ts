// apply.test.ts: the page applies a finding only where its edits match the
// code, replays the chosen findings most severe first whatever the click
// order, names a conflict instead of forcing it, and Apply all leaves a
// rebuilt component and every decision to the designer.

import { describe, expect, it } from "vitest";
import { anchorOf, anchorsOf, applyAllChoice, applyFindings, applyOrder, changedFiles, occurrences } from "../review/apply.js";
import { CARD, sampleAnchored, sampleReview, sampleSources } from "./sample-review.js";

const finding = (id: string) => {
  const f = sampleReview().findings.find((x) => x.id === id);
  if (f === undefined) throw new Error(`no finding ${id}`);
  return f;
};

describe("occurrences", () => {
  it("counts non-overlapping occurrences, and none of the empty text", () => {
    expect(occurrences("aaaa", "aa")).toBe(2);
    expect(occurrences("abc", "d")).toBe(0);
    expect(occurrences("abc", "")).toBe(0);
  });
});

describe("anchorOf", () => {
  it("holds an edit whose old text occurs once, and a two-edit finding made in order", () => {
    expect(anchorOf(sampleSources(), finding("warning-colour"))).toEqual({ ok: true });
    expect(anchorOf(sampleSources(), finding("dismiss-button"))).toEqual({ ok: true });
  });

  it("names an edit that is not in the code, one that occurs twice, and a file that is not there", () => {
    expect(anchorOf(sampleSources(), finding("card-radius"))).toEqual({ ok: false, problem: `its edit's old text is not in ${CARD}` });
    const twice = { ...finding("text-colour"), edits: [{ file: CARD, oldText: "status", newText: "state" }] };
    expect(anchorOf(sampleSources(), twice)).toEqual({ ok: false, problem: `its edit's old text occurs 4 times in ${CARD}, not once` });
    const elsewhere = { ...finding("text-colour"), edits: [{ file: "src/Nope.tsx", oldText: "x", newText: "y" }] };
    expect(anchorOf(sampleSources(), elsewhere)).toEqual({ ok: false, problem: "its edit names src/Nope.tsx, which is not in the repository" });
  });

  it("never applies a decision", () => {
    expect(anchorOf(sampleSources(), finding("card-padding")).ok).toBe(false);
  });
});

describe("applyFindings", () => {
  const { review, sources } = sampleAnchored();

  it("changes only the chosen findings' text", () => {
    const result = applyFindings(sources, review.findings, new Set(["warning-colour"]));
    expect(result.applied).toEqual(["warning-colour"]);
    expect(result.files[CARD]).toBe(sources[CARD]!.replace('? "#f79009"', '? "var(--color-warning)"'));
    expect(changedFiles(sources, result.files).map((c) => c.path)).toEqual([CARD]);
  });

  it("replays most severe first, then in the review's order, whatever the order chosen", () => {
    const a = applyFindings(sources, review.findings, new Set(["text-colour", "success-colour", "warning-colour"]));
    const b = applyFindings(sources, review.findings, new Set(["warning-colour", "text-colour", "success-colour"]));
    expect(a.applied).toEqual(["warning-colour", "success-colour", "text-colour"]);
    expect(b).toEqual(a);
    expect(applyOrder(review.findings).map((f) => f.severity)).toEqual(["critical", "critical", "major", "major", "minor", "minor", "minor"]);
  });

  it("undoes a finding by replaying without it, back to the original text", () => {
    const applied = applyFindings(sources, review.findings, new Set(["warning-colour", "text-colour"]));
    const undone = applyFindings(sources, review.findings, new Set(["text-colour"]));
    expect(undone.files[CARD]).not.toBe(applied.files[CARD]);
    expect(undone.files[CARD]).toContain('"#f79009"');
    expect(applyFindings(sources, review.findings, new Set()).files).toEqual(sources);
  });

  it("names a finding whose text an earlier one took away, and leaves it out", () => {
    const result = applyFindings(sources, review.findings, new Set(["dismiss-button", "button-background"]));
    expect(result.applied).toEqual(["dismiss-button"]);
    expect(result.notApplied).toEqual([
      { id: "button-background", why: `it conflicts with a finding applied before it: its edit's old text is not in ${CARD}` },
    ]);
    expect(result.files[CARD]).toContain('import { Button } from "./Button";');
    expect(result.files[CARD]).toContain("<Button>Dismiss</Button>");
  });

  it("leaves out a decision and an edit that does not match, with why", () => {
    const result = applyFindings(sources, review.findings, new Set(["card-padding", "card-radius"]));
    expect(result.applied).toEqual([]);
    expect(result.notApplied.map((n) => n.id)).toEqual(["card-padding", "card-radius"]);
    expect(result.files).toEqual(sources);
  });
});

describe("applyAllChoice", () => {
  it("takes every applicable finding but the rebuilt component, which it names, and no decision", () => {
    const { review, anchors } = sampleAnchored();
    expect(applyAllChoice(review, anchors)).toEqual({
      ids: ["button-background", "warning-colour", "success-colour", "text-colour"],
      leftForDesigner: ["dismiss-button"],
    });
  });

  it("leaves a finding whose edit does not match the code", () => {
    const review = sampleReview();
    const anchors = anchorsOf(sampleSources(), review);
    expect(anchors["card-radius"]?.ok).toBe(false);
    expect(applyAllChoice(review, anchors).ids).not.toContain("card-radius");
  });
});
