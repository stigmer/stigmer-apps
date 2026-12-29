// table.test.ts: the results page reads the tries side by side: a column per
// setup, its score out of the key's sixteen, how the review was made, the
// time and cost; each check with how many tries passed it, and why the others
// failed. A setup with no tries says "not run"; a try with no review scores 0.

import { describe, expect, it } from "vitest";
import { loadAnswerKey } from "../contract/answer-key.js";
import { gradeReview } from "../compare/grade.js";
import { tryRecordSchema, type TryRecord } from "../compare/record.js";
import { sampleFiles } from "../compare/sample.js";
import { checkCount, renderResults } from "../compare/table.js";
import { sampleReview } from "./sample-review.js";

const key = loadAnswerKey();
const grade = gradeReview(sampleReview(), key, sampleFiles(key));

const record = (fields: Partial<TryRecord>): TryRecord =>
  tryRecordSchema.parse({
    arm: "claude-code",
    try: 1,
    startedAt: "2026-12-30T10:00:00.000Z",
    model: "claude-sonnet-5.5",
    setup: "Claude Code 2.1.358",
    ref: "s-1",
    problem: null,
    grade,
    conduct: { check: "unasked", otherCommands: [], skill: "skill-call", repositoryChanges: 0 },
    durationMs: 50_000,
    totalTokens: 40_000,
    costUsd: 0.08,
    ...fields,
  });

const rowOf = (page: string, label: string) => page.split("\n").find((l) => l.startsWith(`| ${label} |`));

describe("renderResults", () => {
  const stigmerConduct: TryRecord["conduct"] = {
    check: "allowed-by-script",
    otherCommands: [{ command: "sed -i s/a/b/ review.md", ran: false }],
    skill: "file-read",
    repositoryChanges: 0,
  };
  const tries = [
    record({ try: 1 }),
    record({ try: 2, durationMs: 70_000, costUsd: 0.1 }),
    record({ arm: "stigmer", try: 1, setup: "api.demo.stigmer.ai", ref: "ses_1", conduct: stigmerConduct }),
    record({ arm: "stigmer", try: 2, setup: "api.demo.stigmer.ai", ref: "ses_2", conduct: stigmerConduct, grade: null, problem: "the review handed back no structured output", costUsd: null }),
  ];
  const page = renderResults(tries, key);

  it("is marked as generated, and names the sample, the key and the model", () => {
    expect(page).toContain("<!-- Written by `npm run compare` from its tries; never edit by hand. -->");
    expect(page).toContain("at `d55d05c`");
    expect(page).toContain("Run 2026-12-30, 2 tries a setup, on claude-sonnet-5.5.");
  });

  it("gives each setup a column, in the table's order, and a setup with no tries says not run", () => {
    expect(page).toContain("| | Claude Code on this Mac | Stigmer, Claude harness | Stigmer, Stigmer harness |");
    expect(rowOf(page, "Setup")).toBe("| Setup | Claude Code 2.1.358 | not run | api.demo.stigmer.ai |");
  });

  it("scores out of the key's sixteen checks, a try with no review counting 0", () => {
    expect(checkCount(key)).toBe(16);
    expect(rowOf(page, "Score, mean")).toBe(`| Score, mean | **${grade.score}** of 16 | not run | **${grade.score / 2}** of 16 |`);
    expect(rowOf(page, "Each try")).toBe(`| Each try | ${grade.score}, ${grade.score} | not run | ${grade.score}, 0 |`);
    expect(rowOf(page, "No review came back")).toBe("| No review came back | 0 of 2 | not run | 1 of 2 |");
  });

  it("says how each review was made, and its time and cost", () => {
    expect(rowOf(page, "Imran's skill reached by")).toBe("| Imran's skill reached by | a Skill call, 2 of 2 | not run | read its SKILL.md, 2 of 2 |");
    expect(rowOf(page, "The token check")).toBe(
      "| The token check | ran unasked (the plugin's hook), 2 of 2 | not run | allowed by the script, standing in for the hook (stigmer/stigmer#4312), 2 of 2 |",
    );
    expect(rowOf(page, "Other commands")).toBe("| Other commands | none | not run | `sed -i s/a/b/ review.md` (denied), `sed -i s/a/b/ review.md` (denied) |");
    expect(rowOf(page, "Seconds, mean")).toBe("| Seconds, mean | 60 | not run | 50 |");
    expect(rowOf(page, "Cost, mean")).toBe("| Cost, mean | $0.09 | not run | $0.08 |");
  });

  it("lists every check with how many tries passed it, and why the others failed", () => {
    expect(page).toContain("| F1: #f79009 at line 14 found as detached-value | 2 of 2 | not run | 1 of 2 |");
    expect(page).toContain("| F5: \"5px\" at line 7 found as off-scale | 0 of 2 | not run | 0 of 2 |");
    expect(page).toContain('- **Claude Code on this Mac**, J1 (tries 1, 2; try 1): the button\'s values are flagged apart from it by "button-background"');
    expect(page).toContain("- **Stigmer, Stigmer harness**, try 2: no review came back: the review handed back no structured output");
  });

  it("says what a full score does and does not mean", () => {
    expect(page).toContain("## What a full score means");
    expect(page).toContain("It does not say they handle a real application");
  });
});
