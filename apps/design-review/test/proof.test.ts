// proof.test.ts: the proof reads a run's events the way the live run is read:
// the check allowed by the hook passes; an ask, a denial, a check that asked,
// or a missing check fails.

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findFile, proofFailures, sessionIdFrom, summarizeEvents } from "../scripts/proof.js";

const CHECK = "dwic-audit --json --no-baseline --no-telemetry";

function ndjson(...events: object[]): string {
  return events.map((e) => JSON.stringify(e)).join("\n") + "\n";
}

const checkAllowed = { type: "agent.tool_use", id: "tu_1", name: "Bash", input: { command: CHECK }, evaluated_permission: "allow" };
const readCall = { type: "agent.tool_use", id: "tu_2", name: "Read", input: { file_path: "/w/src/a.tsx" } };

describe("summarizeEvents and proofFailures", () => {
  it("passes a run whose check the hook allowed and that asked nothing", () => {
    const summary = summarizeEvents(ndjson({ type: "user.message" }, checkAllowed, readCall, { type: "stigmer.run.status", phase: "completed" }));
    expect(summary.checkRuns.map((c) => c.id)).toEqual(["tu_1"]);
    expect(summary.toolCalls).toHaveLength(2);
    expect(summary.phases).toEqual(["completed"]);
    expect(proofFailures(summary, null)).toEqual([]);
  });

  it("fails a run that never ran the check", () => {
    expect(proofFailures(summarizeEvents(ndjson(readCall)), null)).toEqual(["the token check never ran"]);
  });

  it("fails a run whose check asked, and names the ask and the denial", () => {
    const failures = proofFailures(
      summarizeEvents(
        ndjson(
          { ...checkAllowed, evaluated_permission: "ask" },
          { type: "stigmer.permission.asked", tool_use_id: "tu_1", policy_source: "builtin_category" },
          { type: "user.tool_confirmation", result: "deny", tool_use_id: "tu_1", deny_message: "nobody to ask" },
        ),
      ),
      null,
    );
    expect(failures).toEqual([
      'the token check was evaluated "ask", not allowed by the plugin\'s hook',
      "a call asked for approval (tu_1, builtin_category)",
      "a call was denied (tu_1: nobody to ask)",
    ]);
  });

  it("does not count a look-alike command as the check", () => {
    const summary = summarizeEvents(ndjson({ ...checkAllowed, input: { command: `${CHECK}; ls` } }));
    expect(summary.checkRuns).toEqual([]);
  });

  it("names a review problem and unreadable lines", () => {
    const summary = summarizeEvents(ndjson(checkAllowed) + "not json\n");
    expect(proofFailures(summary, "the run saved no review.json")).toEqual([
      "the run saved no review.json",
      "1 event line(s) could not be read",
    ]);
  });
});

describe("findFile", () => {
  it("finds a file in a nested folder, and null when there is none", () => {
    const dir = mkdtempSync(join(tmpdir(), "design-review-"));
    mkdirSync(join(dir, "turn", ".stigmer", "outputs"), { recursive: true });
    writeFileSync(join(dir, "turn", ".stigmer", "outputs", "review.json"), "{}");
    expect(findFile(dir, "review.json")).toBe(join(dir, "turn", ".stigmer", "outputs", "review.json"));
    expect(findFile(dir, "review.md")).toBeNull();
    expect(findFile(join(dir, "missing"), "review.json")).toBeNull();
  });
});

describe("sessionIdFrom", () => {
  it("reads the session header's id", () => {
    expect(sessionIdFrom("Agent:      design-reviewer\nSession:    ses_01abc\nModel:      claude-sonnet-5.5\n\n")).toBe("ses_01abc");
    expect(sessionIdFrom("no header")).toBeUndefined();
  });
});
