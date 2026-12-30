// reviews.ts: one review on Stigmer, through the SDK: start it, follow it,
// read what it handed back. The page's server and `npm run review` both run
// it, so the script proves the path the page takes.
//
// - `startReview` creates the run that is the review's one turn, bootstrapping
//   its conversation on the design reviewer with the repository pinned at a
//   commit, the harness, the model (the other harness drops the Agent's own),
//   the cost cap, and the review's wire schema as its structured-output
//   schema, so the answer comes back as data held to that shape.
// - `followReview` folds the conversation's log (`SessionLog`, as the SDK's
//   `sendAndWait` does) and yields what the page shows: each step as Stigmer's
//   chat words it (`stepPhrase`, the token check named as such), each ask,
//   then how the turn ended. It reads
//   the log from its start, so a finished review is read again without
//   running anything, and a review followed after a restart picks up where it
//   is.
// - `reviewOutcome` checks the ended turn's structured output with the full
//   contract (`reviewSchema`, whose rules the wire schema cannot carry), and
//   reads the commit from the conversation's own git resource, never from the
//   review, which may leave it null.

import type { JsonObject } from "@bufbuild/protobuf";
import type { Run } from "@stigmer/apis/ai/stigmer/agentic/run/v1/api_pb";
import type { Session } from "@stigmer/apis/ai/stigmer/agentic/session/v1/api_pb";
import { Harness } from "@stigmer/apis/ai/stigmer/agentic/session/v1/enum_pb";
import {
  followSession,
  SessionLog,
  startTurn,
  stepPhrase,
  turnOutcomeOf,
  type RunInput,
  type SessionEventsClient,
  type ToolUse,
  type TurnOutcome,
} from "@stigmer/client";
import { reviewSchema, reviewWireSchema, type Review } from "../contract/review.js";
import { isReviewCheck } from "../plugin/hooks/review-commands.mjs";
import { HARNESSES, type AskFrame, type HarnessName, type ReviewedRepo, type ReviewUsage } from "../review/model.js";
import { AGENT_SLUG, MAX_COST_USD, MODEL } from "../scripts/manifest.js";
import { SHELL_TOOLS } from "../scripts/proof.js";

export { HARNESSES, type HarnessName };

const HARNESS: Record<HarnessName, Harness> = { stigmer: Harness.STIGMER, claude: Harness.CLAUDE };

/** The slice of the SDK's client a review uses; `Stigmer` from `createNodeClient` is one. */
export interface ReviewClient {
  readonly run: {
    create(input: RunInput): Promise<Run>;
    get(id: string): Promise<Run>;
  };
  readonly session: SessionEventsClient["session"] & {
    get(id: string): Promise<Session>;
    confirmToolUse(input: { sessionId: string; toolUseId: string; result: "allow" | "deny"; denyMessage?: string }): Promise<unknown>;
    interrupt(input: { sessionId: string }): Promise<unknown>;
  };
}

/** The message that starts a review. */
export function reviewMessage(repo: Pick<ReviewedRepo, "url" | "commit">): string {
  return `Review the repository in your workspace: ${repo.url} at commit ${repo.commit}.`;
}

/** The run that starts a review: what `startReview` sends (exported for its test). */
export function reviewRunInput(org: string, repo: ReviewedRepo, harness: HarnessName): Parameters<typeof startTurn>[1] {
  return {
    org,
    message: reviewMessage(repo),
    sessionSpec: {
      agentRef: { org, slug: AGENT_SLUG },
      harness: HARNESS[harness],
      resources: [{ name: repo.name, gitRepository: { url: repo.url, commit: repo.commit } }],
    },
    runConfig: { modelName: MODEL, maxCostUsd: MAX_COST_USD },
    structuredOutputSchema: reviewWireSchema() as JsonObject,
  };
}

/** Starts a review; its conversation and the run that is its turn. */
export async function startReview(
  client: ReviewClient,
  org: string,
  repo: ReviewedRepo,
  harness: HarnessName,
): Promise<{ sessionId: string; runId: string }> {
  const { sessionId, runId } = await startTurn(client, reviewRunInput(org, repo, harness));
  return { sessionId, runId };
}

/**
 * A step's line as Stigmer's chat words it, with the token check named as
 * such: "Ran the token check", not "Ran a command".
 */
export function stepText(tool: ToolUse): string {
  const { text } = stepPhrase(tool);
  const command = tool.input.command;
  if (!SHELL_TOOLS.has(tool.name) || typeof command !== "string" || !isReviewCheck(command)) return text;
  return text.replace(/a command$/, "the token check");
}

/**
 * What a followed review shows, in order. An ask also carries the asked
 * shell call's command, for a script that answers in the hook's place (the
 * comparison, while stigmer/stigmer#4312 is open); the page's stream copies
 * only the frame's own fields (`server/api.ts`).
 */
export type ReviewEvent =
  | { readonly type: "step"; readonly id: string; readonly text: string; readonly state: ToolUse["state"] }
  | ({ readonly type: "ask"; readonly command: string | undefined } & AskFrame)
  | { readonly type: "ended"; readonly outcome: TurnOutcome };

/**
 * Follows a review's turn: the run named, or the conversation's first turn
 * when none is (a review reopened after the server restarted). Yields each
 * step when it first appears and again whenever its words or state change,
 * each ask once while the conversation waits on it, and the outcome once the
 * turn has ended; then returns. Ends quietly when `signal` aborts.
 */
export async function* followReview(
  client: SessionEventsClient,
  sessionId: string,
  runId: string | undefined,
  signal?: AbortSignal,
): AsyncGenerator<ReviewEvent> {
  const log = new SessionLog();
  const shown = new Map<string, string>();
  const asked = new Set<string>();
  for await (const frame of followSession(client, sessionId, signal === undefined ? {} : { signal })) {
    if (!log.applyFrame(frame)) continue;
    const fold = log.snapshot();
    const turn = runId === undefined ? fold.turns[0] : fold.turns.find((t) => t.runId === runId);
    if (turn === undefined) continue;
    for (const item of turn.items) {
      if (item.kind !== "tool_use") continue;
      const text = stepText(item);
      const key = `${text}\u0000${item.state}`;
      if (shown.get(item.id) === key) continue;
      shown.set(item.id, key);
      yield { type: "step", id: item.id, text, state: item.state };
    }
    const ended = turn.status !== undefined && turn.ended;
    if (!ended && fold.status.state === "idle" && fold.status.stopReason === "requires_action") {
      for (const ask of turn.asks) {
        if (asked.has(ask.id) || !fold.status.waitingOn.includes(ask.id)) continue;
        asked.add(ask.id);
        const command = ask.input.command;
        yield {
          type: "ask",
          command: SHELL_TOOLS.has(ask.name) && typeof command === "string" ? command : undefined,
          toolUseId: ask.id,
          text: stepText(ask),
          message: ask.ask?.message ?? "",
          preview: ask.ask?.argsPreview ?? "",
        };
      }
    }
    if (ended) {
      yield { type: "ended", outcome: turnOutcomeOf(turn, { run: undefined, runId: turn.runId, sessionId }, fold.lastSeq) };
      return;
    }
  }
}

/** The repository a conversation cloned, from its own git resource. */
export function reviewedRepoOf(session: Session): ReviewedRepo | undefined {
  for (const entry of session.spec?.resources ?? []) {
    if (entry.resource.case !== "gitRepository") continue;
    const { url, commit } = entry.resource.value;
    const match = /^https:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url);
    if (match === null || !/^[0-9a-f]{40}$/.test(commit)) return undefined;
    return { url: `https://github.com/${match[1]}/${match[2]}`, owner: match[1] ?? "", name: match[2] ?? "", commit };
  }
  return undefined;
}

/** A review that came back, or why none did. */
export type ReviewResult = { readonly ok: true; readonly review: Review } | { readonly ok: false; readonly problem: string };

/** The review an ended turn handed back, checked against the whole contract. */
export function reviewOutcome(outcome: TurnOutcome): ReviewResult {
  if (outcome.phase !== "completed") {
    const why = outcome.error !== "" ? `: ${outcome.error}` : outcome.stopCause !== "" ? ` (${outcome.stopCause})` : "";
    return { ok: false, problem: `the review did not complete: it ${outcome.phase === "cancelled" ? "was stopped" : outcome.phase}${why}` };
  }
  return reviewFromOutput(outcome.structuredOutput);
}

/**
 * A turn's structured output checked against the whole contract: Stigmer's
 * (`reviewOutcome`) and Claude Code's (`structured_output` on its result,
 * the comparison's local arm) alike.
 */
export function reviewFromOutput(output: unknown): ReviewResult {
  if (output === undefined || output === null) return { ok: false, problem: "the review handed back no structured output" };
  const parsed = reviewSchema.safeParse(output);
  if (!parsed.success) {
    return {
      ok: false,
      problem: `the review does not match the contract: ${parsed.error.issues.map((i) => `${i.path.join(".") || "review"}: ${i.message}`).join("; ")}`,
    };
  }
  return { ok: true, review: parsed.data };
}

/** The run's usage as the server reports it. */
export async function reviewUsage(client: Pick<ReviewClient, "run">, runId: string): Promise<ReviewUsage> {
  const run = await client.run.get(runId);
  const usage = run.status?.streamingUsage;
  const started = Date.parse(run.status?.startedAt ?? "");
  const completed = Date.parse(run.status?.completedAt ?? "");
  return {
    model: usage?.model || run.spec?.runConfig?.modelName || null,
    totalTokens: usage === undefined ? null : Number(usage.totalTokens),
    estimatedCostUsd: usage?.estimatedCostUsd ?? null,
    durationMs: Number.isFinite(started) && Number.isFinite(completed) ? completed - started : null,
    writeBacks: run.status?.workspaceWriteBacks.length ?? 0,
  };
}
