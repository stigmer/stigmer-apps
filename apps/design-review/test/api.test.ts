// api.test.ts: the page's `/api` over real HTTP, with Stigmer and GitHub
// replaced by recorders. The server holds a key and spends money, so nothing
// that changes anything answers a request that is not JSON from the page's
// own address; only a GitHub repository is reviewed; the events stream sends
// the steps, the ask and then the anchored review, in order, and says why
// when there is no review.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { JsonObject } from "@bufbuild/protobuf";
import type { TurnOutcome } from "@stigmer/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Review } from "../contract/review.js";
import type { ReviewedRepo } from "../review/model.js";
import { apiHandler, type ApiDeps } from "../server/api.js";
import { PAGE_ORIGIN } from "../server/config.js";
import { parseRepoUrl } from "../server/github.js";
import type { HarnessName, ReviewEvent } from "../server/reviews.js";
import { sampleAnchored, sampleReview } from "./sample-review.js";

const repo = sampleAnchored().repo;

let server: Server;
let base: string;
let calls: string[];
let script: ReviewEvent[];

const ended = (fields: Partial<TurnOutcome>): ReviewEvent => ({
  type: "ended",
  outcome: { runId: "run_1", sessionId: "ses_1", phase: "completed", structuredOutput: undefined, error: "", stopCause: "", ...fields } as TurnOutcome,
});

beforeEach(async () => {
  calls = [];
  script = [
    { type: "step", id: "c1", text: "Ran the token check", state: "completed" },
    { type: "ask", command: "ls", toolUseId: "c2", text: "Wants to run a command", message: "Run it?", preview: "ls" },
    ended({ structuredOutput: sampleReview() as unknown as JsonObject }),
  ];
  const deps: ApiDeps = {
    org: "design-review",
    consoleUrl: "https://app.demo.stigmer.ai",
    sample: { repo: repo.url, commit: repo.commit },
    model: "claude-sonnet-5.5",
    maxCostUsd: 2,
    resolveRepo: async (input: string, ref?: string): Promise<ReviewedRepo> => {
      const { owner, name, url } = parseRepoUrl(input);
      calls.push(`resolve ${url} ${ref ?? "-"}`);
      return { owner, name, url, commit: repo.commit };
    },
    startReview: async (r: ReviewedRepo, harness: HarnessName) => {
      calls.push(`start ${r.url} ${harness}`);
      return { sessionId: "ses_1", runId: "run_1" };
    },
    followReview: async function* (sessionId: string, runId: string | undefined) {
      calls.push(`follow ${sessionId} ${runId ?? "-"}`);
      yield* script;
    },
    reviewedRepo: async () => repo,
    anchor: async (r: ReviewedRepo, review: Review) => ({ ...sampleAnchored(), repo: r, review }),
    usage: async () => ({ model: "claude-sonnet-5.5", totalTokens: 1000, estimatedCostUsd: 0.3, durationMs: 60_000, writeBacks: 0 }),
    answerAsk: async (sessionId, toolUseId, answer) => {
      calls.push(`answer ${sessionId} ${toolUseId} ${answer}`);
    },
    stop: async (sessionId) => {
      calls.push(`stop ${sessionId}`);
    },
  };
  const api = apiHandler(deps);
  server = createServer((req, res) => {
    void api(req, res).then((served) => {
      if (!served) res.writeHead(404).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const post = (path: string, body: unknown, headers: Record<string, string> = { origin: PAGE_ORIGIN, "content-type": "application/json" }) =>
  fetch(`${base}${path}`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers });

async function frames(path: string): Promise<Array<{ event: string; data: unknown }>> {
  const text = await (await fetch(`${base}${path}`)).text();
  return text
    .split("\n\n")
    .filter((block) => block.startsWith("event: "))
    .map((block) => {
      const [eventLine, dataLine] = block.split("\n");
      return { event: (eventLine ?? "").slice("event: ".length), data: JSON.parse((dataLine ?? "").slice("data: ".length)) as unknown };
    });
}

describe("GET /api/config", () => {
  it("names the sample, the harnesses, the model and cap, and the console", async () => {
    expect(await (await fetch(`${base}/api/config`)).json()).toEqual({
      sample: { repo: repo.url, commit: repo.commit },
      harnesses: ["stigmer", "claude"],
      model: "claude-sonnet-5.5",
      maxCostUsd: 2,
      org: "design-review",
      consoleUrl: "https://app.demo.stigmer.ai",
    });
  });
});

describe("what changes anything", () => {
  it("refuses another site's Origin, no Origin, and a body that is not JSON, starting nothing", async () => {
    const body = { repo: repo.url, harness: "stigmer" };
    for (const headers of <Record<string, string>[]>[
      { origin: "https://evil.example", "content-type": "application/json" },
      { "content-type": "application/json" },
      { origin: "http://127.0.0.1:5173", "content-type": "application/json" },
      { origin: PAGE_ORIGIN, "content-type": "text/plain" },
      { origin: PAGE_ORIGIN, "content-type": "application/x-www-form-urlencoded" },
    ]) {
      expect((await post("/api/reviews", body, headers)).status, JSON.stringify(headers)).toBe(403);
    }
    expect((await post("/api/reviews/ses_1/stop", {}, { "content-type": "application/json" })).status).toBe(403);
    expect((await post("/api/reviews", "not json")).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("refuses a repository that is not on GitHub, and a harness that is not one of the two", async () => {
    const refused = await post("/api/reviews", { repo: "https://gitlab.com/a/b", harness: "stigmer" });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toMatch(/GitHub repository/);
    expect((await post("/api/reviews", { repo: repo.url, harness: "codex" })).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("starts a review at the resolved commit and answers its conversation", async () => {
    const res = await post("/api/reviews", { repo: repo.url, ref: "main", harness: "claude" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sessionId: "ses_1", repo });
    expect(calls).toEqual([`resolve ${repo.url} main`, `start ${repo.url} claude`]);
  });

  it("answers an ask and stops a review, and refuses an answer that is neither allow nor deny", async () => {
    expect((await post("/api/reviews/ses_1/asks/c2", { answer: "allow" })).status).toBe(200);
    expect((await post("/api/reviews/ses_1/asks/c2", { answer: "maybe" })).status).toBe(400);
    expect((await post("/api/reviews/ses_1/stop", {})).status).toBe(200);
    expect(calls).toEqual(["answer ses_1 c2 allow", "stop ses_1"]);
  });
});

describe("GET /api/reviews/:sessionId/events", () => {
  it("sends the steps, the ask, then the anchored review with its usage, in order", async () => {
    await post("/api/reviews", { repo: repo.url, harness: "stigmer" });
    const sent = await frames("/api/reviews/ses_1/events");
    expect(sent.map((f) => f.event)).toEqual(["step", "ask", "review"]);
    expect(sent[0]?.data).toEqual({ id: "c1", text: "Ran the token check", state: "completed" });
    expect(sent[1]?.data).toEqual({ toolUseId: "c2", text: "Wants to run a command", message: "Run it?", preview: "ls" });
    expect(sent[2]?.data).toEqual({
      ok: true,
      anchored: sampleAnchored(),
      usage: { model: "claude-sonnet-5.5", totalTokens: 1000, estimatedCostUsd: 0.3, durationMs: 60_000, writeBacks: 0 },
      runId: "run_1",
    });
    expect(calls.at(-1)).toBe("follow ses_1 run_1");
  });

  it("follows a conversation it did not start from its first turn, as a reopened review", async () => {
    await frames("/api/reviews/ses_9/events");
    expect(calls).toEqual(["follow ses_9 -"]);
  });

  it("says why there is no review: a failed turn, or output the contract refuses", async () => {
    script = [ended({ phase: "failed", error: "the model refused" })];
    expect((await frames("/api/reviews/ses_1/events")).at(-1)?.data).toMatchObject({ ok: false, problem: "the review did not complete: it failed: the model refused" });
    script = [ended({ structuredOutput: { repo: "x" } })];
    expect((await frames("/api/reviews/ses_1/events")).at(-1)?.data).toMatchObject({ ok: false, problem: expect.stringMatching(/does not match the contract/) });
  });

  it("refuses an id that is not one", async () => {
    expect((await fetch(`${base}/api/reviews/${encodeURIComponent("a b")}/events`)).status).toBe(400);
  });
});
