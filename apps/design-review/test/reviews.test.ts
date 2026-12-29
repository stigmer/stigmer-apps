// reviews.test.ts: a review starts as one run that bootstraps its
// conversation (the agent, the repository at its commit, the harness, the
// model, the cap and the wire schema); following it yields each step in
// Stigmer's words, each ask once, then the outcome; the outcome is held to the
// whole contract; the commit is read from the conversation's own resource.
// The client is a fake whose stream serves a hand-built session log in the
// frame shape the SDK's `followSession` reads.

import { create, type JsonObject } from "@bufbuild/protobuf";
import { RunSchema, type Run } from "@stigmer/apis/ai/stigmer/agentic/run/v1/api_pb";
import { SessionSchema } from "@stigmer/apis/ai/stigmer/agentic/session/v1/api_pb";
import { Harness } from "@stigmer/apis/ai/stigmer/agentic/session/v1/enum_pb";
import type { SessionEvent } from "@stigmer/apis/ai/stigmer/agentic/session/v1/event_pb";
import { SessionEventListSchema, type StreamSessionEventsRequest } from "@stigmer/apis/ai/stigmer/agentic/session/v1/io_pb";
import type { RunInput, TurnOutcome } from "@stigmer/client";
import { describe, expect, it } from "vitest";
import { reviewWireSchema } from "../contract/review.js";
import { AGENT_SLUG, MAX_COST_USD, MODEL } from "../scripts/manifest.js";
import {
  followReview,
  reviewedRepoOf,
  reviewOutcome,
  reviewRunInput,
  reviewUsage,
  startReview,
  type ReviewClient,
  type ReviewEvent,
} from "../server/reviews.js";
import { sampleAnchored, sampleReview } from "./sample-review.js";
import { event, frameOf, RUN, SESSION } from "./session-log.js";

const CHECK = "dwic-audit --json --no-baseline --no-telemetry";
const repo = sampleAnchored().repo;

/** A whole review's log: the check asks and is allowed, a file is read, the review comes back, the turn completes. */
function reviewLog(output: JsonObject = sampleReview() as unknown as JsonObject, phase = "completed"): SessionEvent[] {
  return [
    event(1, { case: "userMessage", value: { id: "u1", content: [{ type: "text", text: "Review it." }] } }),
    event(2, { case: "stigmerRunStatus", value: { id: "s1", phase: "running" } }),
    event(3, { case: "agentToolUse", value: { id: "c1", name: "Bash", input: { command: CHECK }, evaluatedPermission: "ask" } }),
    event(4, { case: "stigmerPermissionAsked", value: { id: "a1", toolUseId: "c1", message: "Run a command?", argsPreview: CHECK } }),
    event(5, { case: "stigmerRunStatus", value: { id: "s2", phase: "waiting" } }),
    event(6, { case: "sessionStatusIdle", value: { id: "i1", stopReason: { type: "requires_action", eventIds: ["c1"] } } }),
    event(7, { case: "userToolConfirmation", value: { id: "y1", toolUseId: "c1", result: "allow" } }),
    event(8, { case: "sessionStatusRunning", value: { id: "r1" } }),
    event(9, { case: "stigmerRunStatus", value: { id: "s3", phase: "running" } }),
    event(10, { case: "agentToolResult", value: { id: "t1", toolUseId: "c1", content: [{ type: "text", text: "{}" }] } }),
    event(11, { case: "agentToolUse", value: { id: "c2", name: "Read", input: { file_path: "/workspace/src/components/StatusCard.tsx" }, evaluatedPermission: "allow" } }),
    event(12, { case: "agentToolResult", value: { id: "t2", toolUseId: "c2", content: [{ type: "text", text: "export function StatusCard" }] } }),
    event(13, { case: "stigmerAgentStructuredOutput", value: { id: `${RUN}.output`, output } }),
    event(14, { case: "stigmerRunStatus", value: { id: "s4", phase, stopCause: phase === "completed" ? "" : phase, error: phase === "failed" ? "the model refused" : "" } }),
  ];
}

/** A client double: the stream serves the log after the place asked for, then ends; the rest records what it was asked. */
function fakeClient(log: SessionEvent[]) {
  const created: RunInput[] = [];
  const requests: StreamSessionEventsRequest[] = [];
  const client: ReviewClient = {
    run: {
      async create(input: RunInput): Promise<Run> {
        created.push(input);
        return create(RunSchema, { metadata: { id: RUN }, spec: { target: { case: "sessionId", value: SESSION } } });
      },
      async get(id: string): Promise<Run> {
        return create(RunSchema, {
          metadata: { id },
          spec: { runConfig: { modelName: MODEL } },
          status: {
            startedAt: "2026-12-29T10:00:00Z",
            completedAt: "2026-12-29T10:01:30Z",
            streamingUsage: { totalTokens: 120_000n, estimatedCostUsd: 0.42, model: "claude-sonnet-5.5" },
          },
        });
      },
    },
    session: {
      async *streamEvents(input: StreamSessionEventsRequest) {
        requests.push(input);
        for (const e of log.filter((x) => x.seq > (input.afterSeq ?? 0n))) {
          yield frameOf(e);
        }
      },
      async listEvents() {
        return create(SessionEventListSchema, {});
      },
      async get(id: string) {
        return create(SessionSchema, {
          metadata: { id },
          spec: { resources: [{ name: repo.name, resource: { case: "gitRepository", value: { url: repo.url, commit: repo.commit } } }] },
        });
      },
      async confirmToolUse() {
        return {};
      },
      async interrupt() {
        return {};
      },
    },
  };
  return { client, created, requests };
}

async function collect(events: AsyncIterable<ReviewEvent>, until?: (e: ReviewEvent) => boolean): Promise<ReviewEvent[]> {
  const seen: ReviewEvent[] = [];
  for await (const e of events) {
    seen.push(e);
    if (until?.(e)) break;
  }
  return seen;
}

describe("startReview", () => {
  it("bootstraps the conversation on the reviewer with the repository at its commit, the harness, the model, the cap and the wire schema", async () => {
    const { client, created } = fakeClient([]);
    expect(await startReview(client, "design-review", repo, "claude")).toEqual({ sessionId: SESSION, runId: RUN });
    expect(created).toHaveLength(1);
    const run = created[0]!;
    expect(run.org).toBe("design-review");
    expect(run.message).toBe(`Review the repository in your workspace: ${repo.url} at commit ${repo.commit}.`);
    expect(run.sessionSpec).toEqual({
      agentRef: { org: "design-review", slug: AGENT_SLUG },
      harness: Harness.CLAUDE,
      resources: [{ name: "design-drift-sample", gitRepository: { url: repo.url, commit: repo.commit } }],
    });
    expect(run.runConfig).toEqual({ modelName: MODEL, maxCostUsd: MAX_COST_USD });
    expect(run.structuredOutputSchema).toEqual(reviewWireSchema());
    expect(reviewRunInput("o", repo, "stigmer").sessionSpec?.harness).toBe(Harness.STIGMER);
  });
});

describe("followReview", () => {
  it("yields each step in Stigmer's words as it changes, the ask once, then the outcome with the structured output", async () => {
    const { client, requests } = fakeClient(reviewLog());
    const events = await collect(followReview(client, SESSION, RUN));
    expect(requests[0]?.afterSeq).toBe(0n);
    const steps = events.filter((e) => e.type === "step");
    expect(steps.map((s) => (s.type === "step" ? [s.id, s.state, s.text] : []))).toEqual([
      ["c1", "waiting", "Wants to run the token check"],
      ["c1", "running", "Running the token check"],
      ["c1", "completed", "Ran the token check"],
      ["c2", "running", "Reading StatusCard.tsx"],
      ["c2", "completed", "Read StatusCard.tsx"],
    ]);
    const asks = events.filter((e) => e.type === "ask");
    expect(asks).toEqual([
      { type: "ask", command: CHECK, toolUseId: "c1", text: "Wants to run the token check", message: "Run a command?", preview: CHECK },
    ]);
    const last = events.at(-1);
    expect(last?.type).toBe("ended");
    const outcome = last?.type === "ended" ? last.outcome : undefined;
    expect(outcome?.phase).toBe("completed");
    expect(outcome?.runId).toBe(RUN);
    expect(outcome?.structuredOutput).toEqual(sampleReview());
  });

  it("follows the conversation's first turn when no run is named, as a reopened review is", async () => {
    const { client } = fakeClient(reviewLog());
    const events = await collect(followReview(client, SESSION, undefined));
    expect(events.at(-1)?.type).toBe("ended");
  });

  it("yields the ask while the conversation waits on it, before the turn ends", async () => {
    const { client } = fakeClient(reviewLog().slice(0, 6));
    const events = await collect(followReview(client, SESSION, RUN), (e) => e.type === "ask");
    expect(events.map((e) => e.type)).toEqual(["step", "ask"]);
  });
});

const outcomeOf = (fields: Partial<TurnOutcome>): TurnOutcome =>
  ({ phase: "completed", structuredOutput: undefined, error: "", stopCause: "", ...fields }) as TurnOutcome;

describe("reviewOutcome", () => {
  it("takes a completed turn's output that matches the whole contract", () => {
    expect(reviewOutcome(outcomeOf({ structuredOutput: sampleReview() as unknown as JsonObject }))).toEqual({ ok: true, review: sampleReview() });
  });

  it("refuses output the wire schema allows but the contract does not, naming the rule", () => {
    const review = sampleReview();
    const bad = { ...review, findings: [review.findings[1], { ...review.findings[1], id: "Not An Id" }] };
    const result = reviewOutcome(outcomeOf({ structuredOutput: bad as unknown as JsonObject }));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.problem).toMatch(/^the review does not match the contract: findings\.1\.id: /);
  });

  it("says why there is no review: a failed or stopped turn, or no output", () => {
    expect(reviewOutcome(outcomeOf({ phase: "failed", error: "the model refused" }))).toEqual({
      ok: false,
      problem: "the review did not complete: it failed: the model refused",
    });
    expect(reviewOutcome(outcomeOf({ phase: "cancelled", stopCause: "interrupted" }))).toEqual({
      ok: false,
      problem: "the review did not complete: it was stopped (interrupted)",
    });
    expect(reviewOutcome(outcomeOf({}))).toEqual({ ok: false, problem: "the review handed back no structured output" });
  });
});

describe("reviewedRepoOf and reviewUsage", () => {
  it("reads the repository and commit from the conversation's own git resource", async () => {
    const { client } = fakeClient([]);
    expect(reviewedRepoOf(await client.session.get(SESSION))).toEqual(repo);
    expect(reviewedRepoOf(create(SessionSchema, {}))).toBeUndefined();
  });

  it("reads the run's model, tokens, cost, duration and write-backs", async () => {
    const { client } = fakeClient([]);
    expect(await reviewUsage(client, RUN)).toEqual({
      model: "claude-sonnet-5.5",
      totalTokens: 120_000,
      estimatedCostUsd: 0.42,
      durationMs: 90_000,
      writeBacks: 0,
    });
  });
});
