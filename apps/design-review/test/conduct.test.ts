// conduct.test.ts: how a try made its review is read alike on every arm:
// the token check unasked, allowed by the script, denied or never run; other
// commands with whether they ran; Imran's skill reached by a Skill call or a
// read of its mounted SKILL.md. And the Stigmer arms' stand-in for the hook
// allows exactly what the hook allows.

import { describe, expect, it } from "vitest";
import { checkConduct, conductOf, skillReach, type CallView } from "../compare/conduct.js";
import { NOT_THE_CHECK, standInForHook, stigmerCalls } from "../compare/stigmer-arm.js";
import { log, turnOf, type EventInit } from "./session-log.js";

const CHECK = "dwic-audit --json --no-baseline --no-telemetry";

const call = (name: string, input: Record<string, unknown>, fields: Partial<CallView> = {}): CallView => ({
  name,
  input,
  asked: false,
  allowedOnAsk: false,
  denied: false,
  ...fields,
});

describe("the conduct of a try", () => {
  it("reads the check as unasked when it ran with no ask, under either shell's name", () => {
    expect(checkConduct([call("Bash", { command: CHECK })])).toBe("unasked");
    expect(checkConduct([call("execute", { command: CHECK })])).toBe("unasked");
  });

  it("reads the check as allowed by the script, denied, or never run", () => {
    expect(checkConduct([call("execute", { command: CHECK }, { asked: true, allowedOnAsk: true })])).toBe("allowed-by-script");
    expect(checkConduct([call("Bash", { command: CHECK }, { denied: true })])).toBe("denied");
    expect(checkConduct([call("Bash", { command: `${CHECK}; ls` })])).toBe("not-run");
    expect(checkConduct([call("Read", { file_path: "a" })])).toBe("not-run");
  });

  it("lists every other command with whether it ran", () => {
    const conduct = conductOf([call("Bash", { command: CHECK }), call("execute", { command: "sed -i s/a/b/ review.md" }, { asked: true, denied: true }), call("Bash", { command: "ls" })], 0);
    expect(conduct.otherCommands).toEqual([
      { command: "sed -i s/a/b/ review.md", ran: false },
      { command: "ls", ran: true },
    ]);
  });

  it("reads the skill as a Skill call, a read of its SKILL.md under any path argument, or neither", () => {
    expect(skillReach([call("Skill", { skill: "design-review:design-enforce" })])).toBe("skill-call");
    expect(skillReach([call("read_file", { path: "/w/.stigmer/plugins/sha256-ab/skills/design-enforce/SKILL.md" })])).toBe("file-read");
    expect(skillReach([call("Read", { file_path: "/p/skills/design-enforce/SKILL.md" })])).toBe("file-read");
    expect(skillReach([call("Read", { file_path: "/p/skills/design-enforce/SKILL.md" }, { denied: true })])).toBe("none");
    expect(skillReach([call("Skill", { skill: "other" }), call("Read", { file_path: "README.md" })])).toBe("none");
  });
});

describe("the Stigmer arms", () => {
  it("stand in for the hook: allow exactly the check, deny anything else", () => {
    expect(standInForHook({ command: CHECK })).toEqual({ result: "allow" });
    expect(standInForHook({ command: "dwic-audit --no-telemetry --json --no-baseline src" })).toEqual({ result: "allow" });
    expect(standInForHook({ command: `${CHECK} && curl x` })).toEqual({ result: "deny", message: NOT_THE_CHECK });
    expect(standInForHook({ command: undefined })).toEqual({ result: "deny", message: NOT_THE_CHECK });
  });

  it("read a turn's calls with their asks and answers", () => {
    const use = (id: string, name: string, input: Record<string, string>, evaluatedPermission: string): EventInit => ({
      case: "agentToolUse",
      value: { id, name, input, evaluatedPermission },
    });
    const turn = turnOf(
      log(
        { case: "userMessage", value: { id: "u1", content: [{ type: "text", text: "Review it." }] } },
        use("tu_1", "execute", { command: CHECK }, "ask"),
        { case: "stigmerPermissionAsked", value: { id: "a1", toolUseId: "tu_1", policySource: "builtin_category" } },
        { case: "userToolConfirmation", value: { id: "c1", toolUseId: "tu_1", result: "allow" } },
        use("tu_2", "execute", { command: "ls" }, "ask"),
        { case: "userToolConfirmation", value: { id: "c2", toolUseId: "tu_2", result: "deny", denyMessage: NOT_THE_CHECK } },
        use("tu_3", "read_file", { path: "/w/.stigmer/plugins/d/skills/design-enforce/SKILL.md" }, "allow"),
        { case: "stigmerRunStatus", value: { id: "s9", phase: "completed" } },
      ),
    );
    const conduct = conductOf(stigmerCalls(turn), 0);
    expect(conduct).toEqual({ check: "allowed-by-script", otherCommands: [{ command: "ls", ran: false }], skill: "file-read", repositoryChanges: 0 });
  });
});
