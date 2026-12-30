// stigmer-review.ts: one review of a repository on Stigmer, start to end,
// through the page's own path (`server/reviews.ts`): start the turn, follow
// it, answer each ask with the caller's answer, then read what came back and
// what the run cost. `npm run review` answers every ask "deny", as an
// unattended run's is answered; the comparison answers in the hook's place
// while stigmer/stigmer#4312 is open (`compare/stigmer-arm.ts`).

import type { Turn } from "@stigmer/client";
import type { ReviewedRepo, ReviewUsage } from "../review/model.js";
import {
  followReview,
  reviewOutcome,
  reviewUsage,
  startReview,
  type HarnessName,
  type ReviewClient,
  type ReviewEvent,
  type ReviewResult,
} from "../server/reviews.js";

/** An ask as the follow yields it. */
export type ReviewAsk = Extract<ReviewEvent, { type: "ask" }>;

/** The answer to one ask: allow it, or deny it with a reason the agent reads. */
export type AskAnswer = { readonly result: "allow" } | { readonly result: "deny"; readonly message: string };

export interface StigmerReviewHooks {
  /** Answers each ask, once, while the conversation waits on it. */
  readonly onAsk: (ask: ReviewAsk) => AskAnswer;
  /** Called once the conversation and its run exist. */
  readonly onStarted?: (ids: { readonly sessionId: string; readonly runId: string }) => void;
  /** Called with each step that has settled (completed, failed or denied), and each answer given. */
  readonly onLine?: (line: string) => void;
}

export interface StigmerReview {
  readonly sessionId: string;
  readonly runId: string;
  /** From the start of the turn to the follow's end, as the person waits. */
  readonly durationMs: number;
  /** Each settled step, in Stigmer's words, with its state. */
  readonly steps: readonly string[];
  readonly result: ReviewResult;
  readonly turn: Turn;
  readonly usage: ReviewUsage;
}

/** Runs one review to its end (module header). */
export async function runStigmerReview(
  client: ReviewClient,
  org: string,
  repo: ReviewedRepo,
  harness: HarnessName,
  hooks: StigmerReviewHooks,
): Promise<StigmerReview> {
  const started = Date.now();
  const { sessionId, runId } = await startReview(client, org, repo, harness);
  hooks.onStarted?.({ sessionId, runId });
  const steps: string[] = [];
  let result: ReviewResult | undefined;
  let turn: Turn | undefined;
  for await (const event of followReview(client, sessionId, runId)) {
    if (event.type === "step") {
      if (event.state !== "running") {
        steps.push(`${event.state}: ${event.text}`);
        hooks.onLine?.(`${event.text}${event.state === "completed" ? "" : ` (${event.state})`}`);
      }
    } else if (event.type === "ask") {
      const answer = hooks.onAsk(event);
      hooks.onLine?.(`asked: ${event.text}; ${answer.result === "allow" ? "allowed" : "denied"}`);
      await client.session.confirmToolUse(
        answer.result === "allow"
          ? { sessionId, toolUseId: event.toolUseId, result: "allow" }
          : { sessionId, toolUseId: event.toolUseId, result: "deny", denyMessage: answer.message },
      );
    } else {
      result = reviewOutcome(event.outcome);
      turn = event.outcome.turn;
    }
  }
  const durationMs = Date.now() - started;
  if (result === undefined || turn === undefined) throw new Error("the follow ended before the turn did");
  const usage = await reviewUsage(client, runId);
  return { sessionId, runId, durationMs, steps, result, turn, usage };
}
