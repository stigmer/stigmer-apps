// hook.test.ts: the plugin's PreToolUse hook allows the review's token check and
// nothing else, and answers in Claude Code's shape, as a process reading stdin.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { decide, isReviewCheck } from "../plugin/hooks/review-commands.mjs";

const hookPath = fileURLToPath(new URL("../plugin/hooks/review-commands.mjs", import.meta.url));

function runHook(input: string): { status: number | null; stdout: string } {
  const result = spawnSync(process.execPath, [hookPath], { input, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout };
}

describe("isReviewCheck", () => {
  it.each([
    "dwic-audit --json --no-baseline --no-telemetry",
    "dwic-audit --no-telemetry --json --no-baseline",
    "dwic-audit --json --no-baseline --no-telemetry .",
    "dwic-audit --json --no-baseline --no-telemetry src/app",
    "  dwic-audit --json  --no-baseline --no-telemetry  ",
  ])("allows %j", (command) => {
    expect(isReviewCheck(command)).toBe(true);
  });

  it.each([
    ["chained after", "dwic-audit --json --no-baseline --no-telemetry; rm -rf ."],
    ["chained with &&", "dwic-audit --json --no-baseline --no-telemetry && curl example.com"],
    ["piped", "dwic-audit --json --no-baseline --no-telemetry | sh"],
    ["redirected", "dwic-audit --json --no-baseline --no-telemetry > out.json"],
    ["substituted", "dwic-audit --json --no-baseline --no-telemetry $(whoami)"],
    ["backticked", "dwic-audit --json --no-baseline --no-telemetry `whoami`"],
    ["a second line", "dwic-audit --json --no-baseline --no-telemetry\nrm -rf ."],
    ["quoted", "dwic-audit --json --no-baseline --no-telemetry 'a b'"],
    ["without --no-telemetry", "dwic-audit --json --no-baseline"],
    ["without --json, so it writes .dwic/", "dwic-audit --no-baseline --no-telemetry"],
    ["without --no-baseline, so it writes the baseline", "dwic-audit --json --no-telemetry"],
    ["with another flag", "dwic-audit --json --no-baseline --no-telemetry --baseline=x.json"],
    ["with --watch", "dwic-audit --json --no-baseline --no-telemetry --watch"],
    ["with a flag twice and one missing", "dwic-audit --json --json --no-telemetry"],
    ["with two paths", "dwic-audit --json --no-baseline --no-telemetry a b"],
    ["through npx", "npx dwic-audit --json --no-baseline --no-telemetry"],
    ["with a variable before it", "DWIC_TELEMETRY=off dwic-audit --json --no-baseline"],
    ["git status", "git status"],
    ["git diff", "git diff"],
    ["git push", "git push"],
    ["npm install", "npm install"],
    ["empty", ""],
  ])("makes no decision %s", (_why, command) => {
    expect(isReviewCheck(command)).toBe(false);
  });
});

describe("decide", () => {
  it("allows the check in Claude Code's PreToolUse shape", () => {
    expect(decide({ tool_name: "Bash", tool_input: { command: "dwic-audit --json --no-baseline --no-telemetry" } })).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "allow",
        permissionDecisionReason: "the design review's token check, run read-only and without telemetry",
      },
    });
  });

  it.each([
    ["another tool", { tool_name: "Write", tool_input: { command: "dwic-audit --json --no-baseline --no-telemetry" } }],
    ["no input", { tool_name: "Bash" }],
    ["a command that is not text", { tool_name: "Bash", tool_input: { command: 1 } }],
    ["not an object", "dwic-audit"],
    ["null", null],
  ])("makes no decision for %s", (_why, call) => {
    expect(decide(call)).toBeNull();
  });
});

describe("the hook as a process", () => {
  it("prints the allow for the check", () => {
    const { status, stdout } = runHook(JSON.stringify({ tool_name: "Bash", tool_input: { command: "dwic-audit --json --no-baseline --no-telemetry" } }));
    expect(status).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ hookSpecificOutput: { permissionDecision: "allow" } });
  });

  it.each([
    ["another command", JSON.stringify({ tool_name: "Bash", tool_input: { command: "git push" } })],
    ["input that is not JSON", "not json"],
  ])("prints nothing and exits 0 for %s", (_why, input) => {
    expect(runHook(input)).toEqual({ status: 0, stdout: "" });
  });
});

describe("the plugin's hooks.json", () => {
  it("runs this script before every Bash call", () => {
    const hooks = JSON.parse(readFileSync(new URL("../plugin/hooks/hooks.json", import.meta.url), "utf8")) as unknown;
    expect(hooks).toEqual({
      hooks: {
        PreToolUse: [
          {
            matcher: "Bash",
            hooks: [{ type: "command", command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/review-commands.mjs"', timeout: 10 }],
          },
        ],
      },
    });
  });
});
