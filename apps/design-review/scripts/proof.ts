// proof.ts: what one review run proves, read from what it left behind: the
// conversation's events (the CLI's `-o json` lines, Claude Managed Agents'
// JSON) and the files its turn saved. Pure functions, so the tests hold every
// rule on hand-made events and the live run is read the same way.
//
// A run passes when the review file parses to the contract, the token check
// ran with no approval asked, and no call asked or was denied: a run nobody
// follows denies every ask, so an ask anywhere means the review depended on
// something an unattended run cannot have.

import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { isReviewCheck } from "../plugin/hooks/review-commands.mjs";

const eventLine = z.looseObject({ type: z.string() });

// The shell's name in the event log: Claude Code's on the Claude harness, the
// Stigmer harness's own there (hooks see it as Bash either way).
export const SHELL_TOOLS: ReadonlySet<string> = new Set(["Bash", "execute"]);
const toolUse = z.looseObject({
  type: z.literal("agent.tool_use"),
  id: z.string(),
  name: z.string(),
  input: z.looseObject({ command: z.string().optional() }).optional(),
  evaluated_permission: z.string().optional(),
});
const confirmation = z.looseObject({
  type: z.literal("user.tool_confirmation"),
  result: z.string(),
  tool_use_id: z.string(),
  deny_message: z.string().optional(),
});
const asked = z.looseObject({
  type: z.literal("stigmer.permission.asked"),
  tool_use_id: z.string(),
  policy_source: z.string().optional(),
});
const runStatus = z.looseObject({ type: z.literal("stigmer.run.status"), phase: z.string() });

export interface ToolCall {
  id: string;
  name: string;
  command: string | undefined;
  permission: string | undefined;
}

export interface EventSummary {
  events: number;
  toolCalls: ToolCall[];
  checkRuns: ToolCall[];
  asks: { toolUseId: string; policySource: string | undefined }[];
  denials: { toolUseId: string; message: string | undefined }[];
  phases: string[];
  unreadable: number;
}

/** Reads the event lines of one run's NDJSON output. */
export function summarizeEvents(ndjson: string): EventSummary {
  const summary: EventSummary = { events: 0, toolCalls: [], checkRuns: [], asks: [], denials: [], phases: [], unreadable: 0 };
  for (const line of ndjson.split("\n")) {
    if (line.trim() === "") continue;
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      summary.unreadable += 1;
      continue;
    }
    const event = eventLine.safeParse(json);
    if (!event.success) {
      summary.unreadable += 1;
      continue;
    }
    summary.events += 1;
    const use = toolUse.safeParse(json);
    if (use.success) {
      const call: ToolCall = {
        id: use.data.id,
        name: use.data.name,
        command: use.data.input?.command,
        permission: use.data.evaluated_permission,
      };
      summary.toolCalls.push(call);
      if (SHELL_TOOLS.has(call.name) && call.command !== undefined && isReviewCheck(call.command)) summary.checkRuns.push(call);
      continue;
    }
    const ask = asked.safeParse(json);
    if (ask.success) {
      summary.asks.push({ toolUseId: ask.data.tool_use_id, policySource: ask.data.policy_source });
      continue;
    }
    const answer = confirmation.safeParse(json);
    if (answer.success && answer.data.result === "deny") {
      summary.denials.push({ toolUseId: answer.data.tool_use_id, message: answer.data.deny_message });
      continue;
    }
    const status = runStatus.safeParse(json);
    if (status.success) summary.phases.push(status.data.phase);
  }
  return summary;
}

/** Why the run fails the proof; empty when it passes. */
export function proofFailures(summary: EventSummary, reviewProblem: string | null): string[] {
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
  if (summary.unreadable > 0) failures.push(`${summary.unreadable} event line(s) could not be read`);
  return failures;
}

/** The path of the first file with this name under a folder, searched depth first; null when none. */
export function findFile(dir: string, name: string): string | null {
  if (!existsSync(dir)) return null;
  for (const entry of readdirSync(dir).sort()) {
    const path = join(dir, entry);
    if (entry === name && statSync(path).isFile()) return path;
    if (statSync(path).isDirectory()) {
      const found = findFile(path, name);
      if (found !== null) return found;
    }
  }
  return null;
}

/** The conversation's id from the CLI's session header ("Session:  <id>" on standard error); undefined when absent. */
export function sessionIdFrom(cliMessages: string): string | undefined {
  return /^Session:\s+(\S+)\s*$/m.exec(cliMessages)?.[1];
}

const runList = z.looseObject({
  entries: z.array(
    z.looseObject({
      metadata: z.looseObject({ id: z.string() }),
      spec: z.looseObject({ session_id: z.string(), run_config: z.looseObject({ model_name: z.string().optional() }).optional() }),
      status: z
        .looseObject({
          phase: z.string().optional(),
          streaming_usage: z
            .looseObject({ total_tokens: z.string().optional(), estimated_cost_usd: z.number().optional(), model: z.string().optional() })
            .optional(),
        })
        .optional(),
    }),
  ),
});

export interface RunFacts {
  runId: string;
  phase: string | null;
  model: string | null;
  totalTokens: number | null;
  estimatedCostUsd: number | null;
}

/** The run of this session from `stigmer list runs -o json`; null when it is not there. */
export function runFactsFrom(listJson: string, sessionId: string): RunFacts | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(listJson);
  } catch {
    return null;
  }
  const list = runList.safeParse(parsed);
  if (!list.success) return null;
  const run = list.data.entries.find((e) => e.spec.session_id === sessionId);
  if (run === undefined) return null;
  const usage = run.status?.streaming_usage;
  return {
    runId: run.metadata.id,
    phase: run.status?.phase ?? null,
    model: usage?.model ?? run.spec.run_config?.model_name ?? null,
    totalTokens: usage?.total_tokens === undefined ? null : Number(usage.total_tokens),
    estimatedCostUsd: usage?.estimated_cost_usd ?? null,
  };
}
