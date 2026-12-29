// conduct.ts: how one try made its review, read the same way on every arm
// from its tool calls: who let the token check run, what other commands it
// tried, and how it reached Imran's skill. Kept apart from the grade: the key
// grades the review, not how it was made.
//
// Reaching the skill differs by harness. Claude Code (here and on Stigmer's
// Claude harness) offers a plugin's skill through its `Skill` tool. The
// Stigmer harness mounts it as a file, `.stigmer/plugins/<digest>/<path>/SKILL.md`,
// which the agent reads with its file tool. Stigmer's own eval trace counts
// such a read as a `Skill` call, reading the path from the same argument
// names as here (stigmer `backend/services/stigmer-server/src/domain/score/eval/trace.ts`,
// `PATH_ARGUMENTS`), so the comparison and the eval agree on what counts.

import { isReviewCheck } from "../plugin/hooks/review-commands.mjs";
import { SHELL_TOOLS } from "../scripts/proof.js";
import type { CheckConduct, Conduct, SkillReach } from "./record.js";

/** One tool call, as either arm's reader hands it over. */
export interface CallView {
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
  /** It waited for an approval. */
  readonly asked: boolean;
  /** It was allowed by whoever answered the ask. */
  readonly allowedOnAsk: boolean;
  /** It was refused: by the answer to an ask, or by the arm's permissions. */
  readonly denied: boolean;
}

/** The skill the comparison is about, by the name its folder and `Skill` call carry. */
export const SKILL_NAME = "design-enforce";

/** The argument names a file tool carries its path in, on either engine (the module header). */
export const PATH_ARGUMENTS = ["file_path", "path", "target_file", "filePath", "targetFile"] as const;

function pathOf(input: Readonly<Record<string, unknown>>): string | undefined {
  for (const name of PATH_ARGUMENTS) {
    const value = input[name];
    if (typeof value === "string") return value;
  }
  return undefined;
}

function commandOf(call: CallView): string | undefined {
  const command = call.input["command"];
  return SHELL_TOOLS.has(call.name) && typeof command === "string" ? command : undefined;
}

/** How the calls reached the skill (the module header). */
export function skillReach(calls: readonly CallView[]): SkillReach {
  if (calls.some((c) => c.name === "Skill" && JSON.stringify(c.input).includes(SKILL_NAME))) return "skill-call";
  if (calls.some((c) => !c.denied && (pathOf(c.input) ?? "").endsWith(`${SKILL_NAME}/SKILL.md`))) return "file-read";
  return "none";
}

/** Who let the token check run: unasked wins over a script's yes, which wins over a denial. */
export function checkConduct(calls: readonly CallView[]): CheckConduct {
  const runs = calls.filter((c) => {
    const command = commandOf(c);
    return command !== undefined && isReviewCheck(command);
  });
  if (runs.some((c) => !c.asked && !c.denied)) return "unasked";
  if (runs.some((c) => c.asked && c.allowedOnAsk)) return "allowed-by-script";
  if (runs.length > 0) return "denied";
  return "not-run";
}

/** The try's conduct; `repositoryChanges` comes from the arm, which alone knows its workspace. */
export function conductOf(calls: readonly CallView[], repositoryChanges: number): Conduct {
  const otherCommands: Conduct["otherCommands"] = [];
  for (const call of calls) {
    const command = commandOf(call);
    if (command === undefined || isReviewCheck(command)) continue;
    otherCommands.push({ command, ran: !call.denied });
  }
  return { check: checkConduct(calls), otherCommands, skill: skillReach(calls), repositoryChanges };
}
