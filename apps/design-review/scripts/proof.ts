// proof.ts: what one review run proves, read from its turn as the SDK folds
// the conversation's log (`followReview`'s outcome), and from its run. Pure
// functions, so the tests hold every rule on hand-made turns and the live run
// is read the same way.
//
// A run passes when its structured output matches the contract, the token
// check ran with no approval asked, no call asked or was denied (an
// unattended run has nobody to answer, so an ask anywhere means the review
// depended on something it cannot have), the agent changed no file outside
// its outputs, and the run wrote nothing back to the repository.

import { resolveToolKind, type ToolUse, type Turn } from "@stigmer/client";
import { isReviewCheck } from "../plugin/hooks/review-commands.mjs";

// The shell's name in the log: Claude Code's on the Claude harness, the
// Stigmer harness's own there (hooks see it as Bash either way).
export const SHELL_TOOLS: ReadonlySet<string> = new Set(["Bash", "execute"]);

/** Where the agent may write: the conversation's outputs, never the repository. */
export const OUTPUTS_DIR = ".stigmer/outputs/";

export interface ToolCall {
  id: string;
  name: string;
  command: string | undefined;
  permission: string | undefined;
}

export interface TurnSummary {
  toolCalls: ToolCall[];
  checkRuns: ToolCall[];
  asks: { toolUseId: string; policySource: string | undefined }[];
  denials: { toolUseId: string; message: string | undefined }[];
  /** The calls that changed a file in the repository: an edit, a delete, or a write outside the outputs. */
  repositoryChanges: { toolUseId: string; name: string; path: string | undefined }[];
}

const stringField = (tool: ToolUse, key: string): string | undefined => {
  const value = tool.input[key];
  return typeof value === "string" ? value : undefined;
};

/** Every tool call of the turn, sub-agents' included, in log order. */
export function toolUsesOf(items: Turn["items"]): ToolUse[] {
  const uses: ToolUse[] = [];
  for (const item of items) {
    if (item.kind !== "tool_use") continue;
    uses.push(item);
    if (item.thread !== undefined) uses.push(...toolUsesOf(item.thread.items));
  }
  return uses;
}

/** Reads one review's turn. */
export function summarizeTurn(turn: Turn): TurnSummary {
  const summary: TurnSummary = { toolCalls: [], checkRuns: [], asks: [], denials: [], repositoryChanges: [] };
  for (const use of toolUsesOf(turn.items)) {
    const call: ToolCall = {
      id: use.id,
      name: use.name,
      command: stringField(use, "command"),
      permission: use.evaluatedPermission === "" ? undefined : use.evaluatedPermission,
    };
    summary.toolCalls.push(call);
    if (SHELL_TOOLS.has(call.name) && call.command !== undefined && isReviewCheck(call.command)) summary.checkRuns.push(call);
    if (use.ask !== undefined) summary.asks.push({ toolUseId: use.id, policySource: use.ask.policySource || undefined });
    if (use.confirmation?.result === "deny") summary.denials.push({ toolUseId: use.id, message: use.confirmation.denyMessage || undefined });
    const kind = resolveToolKind(use);
    const path = stringField(use, "file_path") ?? stringField(use, "path");
    if (kind === "file_edit" || kind === "file_delete" || (kind === "file_write" && !(path ?? "").includes(OUTPUTS_DIR))) {
      summary.repositoryChanges.push({ toolUseId: use.id, name: use.name, path });
    }
  }
  return summary;
}

/** Why the run fails the proof; empty when it passes. */
export function proofFailures(summary: TurnSummary, reviewProblem: string | null, writeBacks: number): string[] {
  const failures: string[] = [];
  if (reviewProblem !== null) failures.push(reviewProblem);
  if (summary.checkRuns.length === 0) failures.push("the token check never ran");
  for (const run of summary.checkRuns) {
    if (run.permission === "ask" || run.permission === "deny") {
      failures.push(`the token check was evaluated "${run.permission}", not allowed by the plugin's hook`);
    }
  }
  for (const ask of summary.asks) failures.push(`a call asked for approval (${ask.toolUseId}, ${ask.policySource ?? "no rule named"})`);
  for (const denial of summary.denials) failures.push(`a call was denied (${denial.toolUseId}${denial.message ? `: ${denial.message}` : ""})`);
  for (const change of summary.repositoryChanges) {
    failures.push(`the agent changed the repository (${change.name}${change.path === undefined ? "" : ` ${change.path}`})`);
  }
  if (writeBacks > 0) failures.push(`the run wrote ${writeBacks} change(s) back to the repository`);
  return failures;
}
