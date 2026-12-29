// proof.test.ts: the proof reads a review's turn the way the live run is
// read, folded from its log: the check allowed by the hook passes; an ask, a
// denial, a check that asked, a missing check, an edit to the repository or a
// write-back fails.

import { describe, expect, it } from "vitest";
import { proofFailures, summarizeTurn } from "../scripts/proof.js";
import { log, turnOf, type EventInit } from "./session-log.js";

const CHECK = "dwic-audit --json --no-baseline --no-telemetry";

const start: EventInit = { case: "userMessage", value: { id: "u1", content: [{ type: "text", text: "Review it." }] } };
const use = (id: string, name: string, input: Record<string, string>, evaluatedPermission = "allow"): EventInit => ({
  case: "agentToolUse",
  value: { id, name, input, evaluatedPermission },
});
const result = (id: string): EventInit => ({ case: "agentToolResult", value: { id: `r-${id}`, toolUseId: id, content: [{ type: "text", text: "ok" }] } });
const done: EventInit = { case: "stigmerRunStatus", value: { id: "s9", phase: "completed" } };

const checkAllowed = use("tu_1", "Bash", { command: CHECK });
const readCall = use("tu_2", "Read", { file_path: "/w/src/a.tsx" });

describe("summarizeTurn and proofFailures", () => {
  it("passes a turn whose check the hook allowed, that asked nothing and wrote only its outputs", () => {
    const summary = summarizeTurn(
      turnOf(log(start, checkAllowed, result("tu_1"), readCall, result("tu_2"), use("tu_3", "Write", { file_path: "/w/.stigmer/outputs/review.md" }), done)),
    );
    expect(summary.checkRuns.map((c) => c.id)).toEqual(["tu_1"]);
    expect(summary.toolCalls).toHaveLength(3);
    expect(proofFailures(summary, null, 0)).toEqual([]);
  });

  it("fails a turn that never ran the check", () => {
    expect(proofFailures(summarizeTurn(turnOf(log(start, readCall, done))), null, 0)).toEqual(["the token check never ran"]);
  });

  it("fails a turn whose check asked, and names the ask and the denial", () => {
    const failures = proofFailures(
      summarizeTurn(
        turnOf(
          log(
            start,
            use("tu_1", "Bash", { command: CHECK }, "ask"),
            { case: "stigmerPermissionAsked", value: { id: "a1", toolUseId: "tu_1", policySource: "builtin_category" } },
            { case: "userToolConfirmation", value: { id: "c1", toolUseId: "tu_1", result: "deny", denyMessage: "nobody to ask" } },
            done,
          ),
        ),
      ),
      null,
      0,
    );
    expect(failures).toEqual([
      'the token check was evaluated "ask", not allowed by the plugin\'s hook',
      "a call asked for approval (tu_1, builtin_category)",
      "a call was denied (tu_1: nobody to ask)",
    ]);
  });

  it("finds the check under the Stigmer harness's shell name, and fails it when it asked", () => {
    const summary = summarizeTurn(turnOf(log(start, use("tu_1", "execute", { command: CHECK }, "ask"), done)));
    expect(summary.checkRuns.map((c) => c.name)).toEqual(["execute"]);
    expect(proofFailures(summary, null, 0)).toEqual(['the token check was evaluated "ask", not allowed by the plugin\'s hook']);
  });

  it("does not count a look-alike command as the check", () => {
    expect(summarizeTurn(turnOf(log(start, use("tu_1", "Bash", { command: `${CHECK}; ls` }), done))).checkRuns).toEqual([]);
  });

  it("fails a turn that edited the repository or wrote outside its outputs, and a run that wrote back", () => {
    const summary = summarizeTurn(
      turnOf(log(start, checkAllowed, use("tu_4", "Edit", { file_path: "/w/src/a.tsx" }), use("tu_5", "Write", { file_path: "/w/src/new.tsx" }), done)),
    );
    expect(proofFailures(summary, null, 1)).toEqual([
      "the agent changed the repository (Edit /w/src/a.tsx)",
      "the agent changed the repository (Write /w/src/new.tsx)",
      "the run wrote 1 change(s) back to the repository",
    ]);
  });

  it("names a review problem first", () => {
    expect(proofFailures(summarizeTurn(turnOf(log(start, checkAllowed, done))), "the review handed back no structured output", 0)).toEqual([
      "the review handed back no structured output",
    ]);
  });
});
