// claude-code.test.ts: the local arm runs Claude Code with the same plugin,
// instructions, schema, model and cap as Stigmer, under the unattended rule,
// with an empty config folder of its own, none of this machine's setup
// carried in; and its stream is read into
// tool calls, refusals and a review checked against the contract.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { reviewWireSchema } from "../contract/review.js";
import {
  CLAUDE_CODE_MODEL,
  claudeCodeArgs,
  claudeCodeCalls,
  claudeCodeEnv,
  claudeCodeReview,
  readClaudeStream,
} from "../compare/claude-code.js";
import { conductOf } from "../compare/conduct.js";
import { MAX_COST_USD, MODEL } from "../scripts/manifest.js";

const stream = readFileSync(new URL("./claude-code-stream.jsonl", import.meta.url), "utf8");

describe("claudeCodeArgs", () => {
  const args = claudeCodeArgs({ pluginDir: "/app/plugin", instructions: "Review.", schema: reviewWireSchema(), message: "Review it.", maxBudgetUsd: MAX_COST_USD });
  const after = (flag: string) => args[args.indexOf(flag) + 1];

  it("runs printed, not bare, with the plugin, the instructions, the schema, the model and the cap", () => {
    expect(args[0]).toBe("-p");
    expect(args).not.toContain("--bare");
    expect(after("--plugin-dir")).toBe("/app/plugin");
    expect(after("--append-system-prompt")).toBe("Review.");
    expect(JSON.parse(after("--json-schema") ?? "")).toEqual(reviewWireSchema());
    expect(after("--max-budget-usd")).toBe("2");
    expect(after("--output-format")).toBe("stream-json");
    expect(args).toContain("--no-session-persistence");
    expect(args.at(-1)).toBe("Review it.");
  });

  it("runs the catalog's model by its API id", () => {
    expect(after("--model")).toBe(CLAUDE_CODE_MODEL);
    expect(MODEL.replace(/\./g, "-")).toBe(CLAUDE_CODE_MODEL);
  });

  it("refuses whatever is not allowed, and allows only the skill and writes to the outputs", () => {
    expect(after("--permission-mode")).toBe("dontAsk");
    expect(after("--tools")).toBe("Read,Grep,Glob,Bash,Write,Skill");
    expect(after("--allowedTools")).toBe("Skill,Edit(./.stigmer/outputs/**)");
  });
});

describe("claudeCodeEnv", () => {
  it("passes only the named variables, the try's own config folder and the key, with the app's bin first", () => {
    const env = claudeCodeEnv(
      {
        PATH: "/usr/bin",
        HOME: "/h",
        TERM: "dumb",
        CLAUDECODE: "1",
        CLAUDE_CONFIG_DIR: "/mine",
        ANTHROPIC_BASE_URL: "http://proxy",
        ANTHROPIC_API_KEY: "old",
        NODE_OPTIONS: "--import tsx",
        npm_config_registry: "http://elsewhere",
      },
      { bin: "/app/node_modules/.bin", configDir: "/tmp/empty" },
      "sk-ant-new",
    );
    expect(env).toEqual({ PATH: "/app/node_modules/.bin:/usr/bin", HOME: "/h", TERM: "dumb", CLAUDE_CONFIG_DIR: "/tmp/empty", ANTHROPIC_API_KEY: "sk-ant-new" });
  });
});

describe("reading the stream", () => {
  // A real stream: one review of the sample by the local arm on 2026-12-29
  // (Claude Code 2.1.358), its local paths replaced with /app and /tmp.
  const read = readClaudeStream(stream);

  it("reads every tool call in order; the check ran and exited non-zero, which is an error but no refusal", () => {
    expect(read.calls.map((c) => c.name)).toEqual(["Bash", "Skill", "Glob", "Read", "Read", "Read", "Read", "Write", "StructuredOutput"]);
    expect(read.calls[0]?.input["command"]).toBe("dwic-audit --json --no-baseline --no-telemetry");
    expect(read.calls[0]?.isError).toBe(true);
    expect(read.result?.denied).toEqual([]);
  });

  it("reads the result: the structured output, the cost, the time and the tokens", () => {
    expect(read.result).toMatchObject({
      subtype: "success",
      isError: false,
      costUsd: 0.107715,
      durationMs: 35814,
      totalTokens: 76363,
      sessionId: "bbf52007-123c-46a4-a407-3b988dba9a4c",
    });
  });

  it("hands the review back checked against the contract", () => {
    expect(claudeCodeReview(read).ok).toBe(true);
  });

  it("reads the conduct as the Stigmer arms' is read: the check unasked, the skill by a Skill call", () => {
    expect(conductOf(claudeCodeCalls(read), 0)).toEqual({ check: "unasked", otherCommands: [], skill: "skill-call", repositoryChanges: 0 });
  });

  it("reads a call the permissions refused as denied", () => {
    const refused = readClaudeStream(
      [
        { type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "ls -la" } }] } },
        { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: "Permission to use Bash has been denied." }] } },
        { type: "result", subtype: "success", is_error: false, permission_denials: [{ tool_name: "Bash", tool_use_id: "t1" }] },
      ]
        .map((f) => JSON.stringify(f))
        .join("\n"),
    );
    expect(conductOf(claudeCodeCalls(refused), 0)).toEqual({ check: "not-run", otherCommands: [{ command: "ls -la", ran: false }], skill: "none", repositoryChanges: 0 });
  });

  it("says why there is no review: no result, a run that did not succeed, output the contract refuses", () => {
    expect(claudeCodeReview(readClaudeStream(""))).toEqual({ ok: false, problem: "Claude Code ended without a result" });
    const over = readClaudeStream(JSON.stringify({ type: "result", subtype: "error_max_budget_usd", is_error: true }));
    expect(claudeCodeReview(over)).toEqual({ ok: false, problem: "the review did not complete: error_max_budget_usd" });
    const bad = readClaudeStream(JSON.stringify({ type: "result", subtype: "success", is_error: false, structured_output: { repo: "x" } }));
    expect(claudeCodeReview(bad)).toMatchObject({ ok: false, problem: expect.stringMatching(/does not match the contract/) });
  });
});
