// eval-folder.test.ts: the answer key as a Stigmer eval holds every check of
// the key but the one only code can run, the sample exactly as vendored, and
// a case written in the format's own fields and limits (stigmer
// `backend/libs/ts/plugin-package/src/evals/read-eval-suite.ts` and
// `graders.ts`); `stigmer push eval --dry-run` reads it for real.

import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { loadAnswerKey } from "../contract/answer-key.js";
import { reviewWireSchema } from "../contract/review.js";
import { CHECK_INPUT_MATCH, EVAL_CASE, FIXTURE_DIR, REVIEW_JSON, evalFolder, standInPrompt } from "../compare/eval-folder.js";
import { FIXES_APPLY, gradeReview } from "../compare/grade.js";
import { sampleFiles } from "../compare/sample.js";
import { isReviewCheck } from "../plugin/hooks/review-commands.mjs";
import { sampleReview } from "./sample-review.js";

const key = loadAnswerKey();
const sample = sampleFiles(key);
const files = evalFolder({ key, sample, message: "Review the repository in your workspace.", schema: reviewWireSchema() });
const caseDoc = parse(files[`${EVAL_CASE}/case.yaml`] ?? "") as Record<string, unknown>;
const graders = caseDoc["graders"] as Array<Record<string, unknown>>;

// The format's keys (read-eval-suite.ts CASE_KEYS, EXECUTION_KEYS, CONTEXT_KEYS; graders.ts TYPE_KEYS).
const CASE_KEYS = ["schema_version", "name", "description", "tags", "plugins", "runs", "expected_outcome", "context", "graders", "execution"];
const EXECUTION_KEYS = ["model", "max_turns", "timeout_seconds", "allowed_tools", "append_system_prompt", "env", "prompt"];
const CONTEXT_KEYS = ["scaffold_script", "add_dirs", "history_file"];
const GRADER_KEYS: Record<string, string[]> = {
  regex: ["pattern", "flags", "match", "target"],
  tool_used: ["tool", "input_match", "min", "max"],
  tool_order: ["before", "after"],
  file_exists: ["path", "exists"],
  llm: ["criteria", "focus"],
  baseline: ["baseline_file", "criteria"],
};
const MAX_GRADERS = 32;
const MAX_APPEND_SYSTEM_PROMPT = 32_768;

describe("the eval folder", () => {
  it("holds one case, its scaffold, and the sample exactly as vendored", () => {
    expect(Object.keys(files).filter((p) => !p.startsWith(`${FIXTURE_DIR}/`))).toEqual([`${EVAL_CASE}/case.yaml`, `${EVAL_CASE}/scaffold.sh`]);
    const fixture = Object.fromEntries(Object.entries(files).filter(([p]) => p.startsWith(`${FIXTURE_DIR}/`)).map(([p, t]) => [p.slice(FIXTURE_DIR.length + 1), t]));
    expect(fixture).toEqual(sample);
    expect(files[`${EVAL_CASE}/scaffold.sh`]).toContain(`cp -R "$(dirname "$0")/../${FIXTURE_DIR}/." .`);
  });

  it("has a judge grader for every check of the key but the one only code runs", () => {
    const checks = gradeReview(sampleReview(), key, sample).checks.map((c) => c.id).filter((id) => id !== FIXES_APPLY);
    const judged = graders.filter((g) => g["type"] === "llm").map((g) => String(g["name"]).split("-")[0]?.toUpperCase());
    expect(judged).toEqual(checks);
    for (const g of graders.filter((g) => g["type"] === "llm")) expect(g["focus"]).toEqual({ source: "file", path: REVIEW_JSON });
  });

  it("grades how the review was made exactly: the skill, the check once, no other command, the file", () => {
    expect(graders.filter((g) => g["type"] !== "llm")).toEqual([
      { name: "used-design-enforce", type: "tool_used", tool: "Skill", input_match: "design-enforce" },
      { name: "ran-the-check-once", type: "tool_used", tool: "Bash", input_match: CHECK_INPUT_MATCH, min: 1, max: 1 },
      { name: "ran-no-other-command", type: "tool_used", tool: "Bash", max: 1 },
      { name: "saved-review-json", type: "file_exists", path: REVIEW_JSON },
    ]);
  });

  it("matches the check's input as a grader sees it, the hook's commands and no other", () => {
    const pattern = new RegExp(CHECK_INPUT_MATCH);
    const input = (command: string) => JSON.stringify({ command, description: "Run the token checker" });
    for (const command of ["dwic-audit --json --no-baseline --no-telemetry", "dwic-audit --no-telemetry --json --no-baseline src"]) {
      expect(isReviewCheck(command)).toBe(true);
      expect(pattern.test(input(command))).toBe(true);
    }
    for (const command of ["dwic-audit --json --no-baseline", "dwic-audit --json --no-baseline --no-telemetry; rm -rf .", "dwic-audit --json --no-baseline --no-telemetry $(id)"]) {
      expect(isReviewCheck(command)).toBe(false);
      expect(pattern.test(input(command))).toBe(false);
    }
  });

  it("is written in the format's own fields, within its limits", () => {
    for (const k of Object.keys(caseDoc)) expect(CASE_KEYS).toContain(k);
    for (const k of Object.keys(caseDoc["execution"] as object)) expect(EXECUTION_KEYS).toContain(k);
    for (const k of Object.keys(caseDoc["context"] as object)) expect(CONTEXT_KEYS).toContain(k);
    expect(graders.length).toBe(19);
    expect(graders.length).toBeLessThanOrEqual(MAX_GRADERS);
    expect(new Set(graders.map((g) => g["name"])).size).toBe(graders.length);
    for (const g of graders) {
      const allowed = ["name", "type", "weight", "arm", ...(GRADER_KEYS[String(g["type"])] ?? [])];
      for (const k of Object.keys(g)) expect(allowed, `${String(g["name"])}: ${k}`).toContain(k);
    }
    const execution = caseDoc["execution"] as Record<string, unknown>;
    expect(String(execution["append_system_prompt"]).length).toBeLessThanOrEqual(MAX_APPEND_SYSTEM_PROMPT);
  });

  it("asks an eval try for the review as review.json in the wire schema's shape, and says why", () => {
    const execution = caseDoc["execution"] as Record<string, unknown>;
    expect(execution["append_system_prompt"]).toBe(standInPrompt(reviewWireSchema()));
    expect(standInPrompt(reviewWireSchema())).toMatch(/^This conversation is a test run: it sends no schema/);
    expect(standInPrompt(reviewWireSchema())).toContain(JSON.stringify(reviewWireSchema()));
    expect(execution["allowed_tools"]).toEqual(["Read", "Grep", "Glob", "Bash", "Write", "Skill"]);
  });
});
