// anchor.test.ts: a finished review is anchored against the files GitHub has
// at the reviewed commit: each cited file read once, a missing one left out so
// its edits do not anchor, and too many files refused.

import { describe, expect, it } from "vitest";
import { anchorReview, citedFiles } from "../server/anchor.js";
import { MAX_FILES } from "../server/github.js";
import { CARD, sampleAnchored, sampleReview, sampleSources } from "./sample-review.js";

const repo = sampleAnchored().repo;

describe("anchorReview", () => {
  it("reads each cited file once and anchors every finding", async () => {
    const reads: string[] = [];
    const anchored = await anchorReview(async (_r, path) => (reads.push(path), sampleSources()[path]), repo, sampleReview());
    expect(reads).toEqual([CARD]);
    expect(anchored).toEqual({ ...sampleAnchored(), sources: { [CARD]: sampleSources()[CARD] } });
    expect(anchored.anchors["warning-colour"]).toEqual({ ok: true });
  });

  it("leaves out a file GitHub does not have, so its edits do not anchor", async () => {
    const anchored = await anchorReview(async () => undefined, repo, sampleReview());
    expect(anchored.sources).toEqual({});
    expect(anchored.anchors["warning-colour"]).toEqual({ ok: false, problem: `its edit names ${CARD}, which is not in the repository` });
  });

  it("refuses a review that cites more files than the page reads", async () => {
    const review = sampleReview();
    const many = { ...review, findings: Array.from({ length: MAX_FILES + 1 }, (_, i) => ({ ...review.findings[4]!, id: `f-${i}`, file: `src/f${i}.css` })) };
    expect(citedFiles(many)).toHaveLength(MAX_FILES + 1);
    await expect(anchorReview(async () => "", repo, many)).rejects.toThrow(`at most ${MAX_FILES}`);
  });
});
