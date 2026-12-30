// api.ts: the page's `/api`, a route table with its dependencies injected, so
// the tests run every route over real HTTP with Stigmer and GitHub replaced.
//
// - `GET /api/config`: the sample, the harnesses, the model and cap, and the
//   console's address for "Open in Stigmer".
// - `POST /api/reviews` `{ repo, ref?, harness }`: resolves the repository to
//   a commit and starts a review; answers `{ sessionId }`.
// - `GET /api/reviews/:sessionId/events`: Server-Sent Events: each step, each
//   ask, then the review with its sources and anchors, or why there is none.
//   It reads the conversation's log from its start, so the same stream
//   reopens a finished review (the page's `?session=`) without running it.
// - `POST /api/reviews/:sessionId/asks/:toolUseId` `{ answer }`: allow or deny
//   an ask.
// - `POST /api/reviews/:sessionId/stop`: interrupts the conversation, as
//   Stigmer's own Stop does, so a review stopped from the page costs no more.
//
// The server holds a key and spends money, so a request that changes anything
// must be JSON (a cross-site form cannot send it without a preflight this
// server never answers) and carry the page's own Origin.

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Review } from "../contract/review.js";
import type { AnchoredReview, AppConfig, ReviewedRepo, ReviewFrame, ReviewUsage, StepFrame } from "../review/model.js";
import { PAGE_ORIGIN } from "./config.js";
import { RepoRefused } from "./github.js";
import { HARNESSES, reviewOutcome, type HarnessName, type ReviewEvent } from "./reviews.js";

export interface ApiDeps {
  readonly org: string;
  readonly consoleUrl: string | undefined;
  readonly sample: { readonly repo: string; readonly commit: string };
  readonly model: string;
  readonly maxCostUsd: number;
  /** Resolves a GitHub link (and a branch, tag or commit) to the repository at a commit. */
  readonly resolveRepo: (repo: string, ref?: string) => Promise<ReviewedRepo>;
  readonly startReview: (repo: ReviewedRepo, harness: HarnessName) => Promise<{ sessionId: string; runId: string }>;
  readonly followReview: (sessionId: string, runId: string | undefined, signal: AbortSignal) => AsyncIterable<ReviewEvent>;
  /** The repository the conversation cloned, from its own resources; undefined when it names none on GitHub. */
  readonly reviewedRepo: (sessionId: string) => Promise<ReviewedRepo | undefined>;
  readonly anchor: (repo: ReviewedRepo, review: Review) => Promise<AnchoredReview>;
  readonly usage: (runId: string) => Promise<ReviewUsage>;
  readonly answerAsk: (sessionId: string, toolUseId: string, answer: "allow" | "deny") => Promise<void>;
  readonly stop: (sessionId: string) => Promise<void>;
}

const ID = /^[A-Za-z0-9_.:-]{1,128}$/;

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function readJson(req: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 16 * 1024) return undefined;
    chunks.push(chunk as Buffer);
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** Why a request that changes something is refused; undefined when it comes from the page. */
export function refusalOf(req: IncomingMessage): string | undefined {
  if (req.headers.origin !== PAGE_ORIGIN) return `Only the page at ${PAGE_ORIGIN} may do this.`;
  if ((req.headers["content-type"] ?? "").split(";")[0]?.trim() !== "application/json") return "Send JSON.";
  return undefined;
}

/** The handler for every `/api` route; answers false for a path it does not serve. */
export function apiHandler(deps: ApiDeps): (req: IncomingMessage, res: ServerResponse) => Promise<boolean> {
  /** The run each review started here is, by conversation; a review reopened after a restart is read from its log. */
  const runs = new Map<string, string>();

  async function streamEvents(res: ServerResponse, sessionId: string): Promise<void> {
    const controller = new AbortController();
    res.on("close", () => controller.abort());
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    const send = (event: string, data: unknown) => {
      if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const keepAlive = setInterval(() => res.write(": still working\n\n"), 15_000);
    try {
      for await (const event of deps.followReview(sessionId, runs.get(sessionId), controller.signal)) {
        if (event.type === "step") send("step", { id: event.id, text: event.text, state: event.state } satisfies StepFrame);
        else if (event.type === "ask") send("ask", { toolUseId: event.toolUseId, text: event.text, message: event.message, preview: event.preview });
        else {
          const runId = event.outcome.runId;
          const usage = await deps.usage(runId).catch(() => null);
          const result = reviewOutcome(event.outcome);
          let frame: ReviewFrame;
          if (!result.ok) {
            frame = { ok: false, problem: result.problem, usage, runId };
          } else {
            const repo = await deps.reviewedRepo(sessionId);
            frame =
              repo === undefined
                ? { ok: false, problem: "the conversation names no GitHub repository at a commit", usage, runId }
                : { ok: true, anchored: await deps.anchor(repo, result.review), usage, runId };
          }
          send("review", frame);
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) send("failed", { problem: message(error) });
    } finally {
      clearInterval(keepAlive);
      res.end();
    }
  }

  return async (req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (!path.startsWith("/api/")) return false;
    const method = req.method ?? "GET";

    if (method === "GET" && path === "/api/config") {
      json(res, 200, {
        sample: deps.sample,
        harnesses: HARNESSES,
        model: deps.model,
        maxCostUsd: deps.maxCostUsd,
        org: deps.org,
        consoleUrl: deps.consoleUrl ?? null,
      } satisfies AppConfig);
      return true;
    }

    const events = /^\/api\/reviews\/([^/]+)\/events$/.exec(path);
    if (method === "GET" && events !== null) {
      const sessionId = decodeURIComponent(events[1] ?? "");
      if (!ID.test(sessionId)) json(res, 400, { error: "That is not a conversation's id." });
      else await streamEvents(res, sessionId);
      return true;
    }

    if (method !== "POST") {
      json(res, 404, { error: "No such route." });
      return true;
    }
    const refused = refusalOf(req);
    if (refused !== undefined) {
      json(res, 403, { error: refused });
      return true;
    }
    const body = await readJson(req);
    if (body === undefined) {
      json(res, 400, { error: "Send one JSON object." });
      return true;
    }

    if (path === "/api/reviews") {
      const harness = HARNESSES.find((h) => h === body.harness);
      if (typeof body.repo !== "string" || harness === undefined || (body.ref !== undefined && typeof body.ref !== "string")) {
        json(res, 400, { error: `Name the repository and a harness: ${HARNESSES.join(" or ")}.` });
        return true;
      }
      try {
        const repo = await deps.resolveRepo(body.repo, body.ref as string | undefined);
        const started = await deps.startReview(repo, harness);
        runs.set(started.sessionId, started.runId);
        json(res, 200, { sessionId: started.sessionId, repo });
      } catch (error) {
        json(res, error instanceof RepoRefused ? 400 : 502, { error: message(error) });
      }
      return true;
    }

    const ask = /^\/api\/reviews\/([^/]+)\/asks\/([^/]+)$/.exec(path);
    if (ask !== null) {
      const [sessionId, toolUseId] = [decodeURIComponent(ask[1] ?? ""), decodeURIComponent(ask[2] ?? "")];
      if (!ID.test(sessionId) || !ID.test(toolUseId) || (body.answer !== "allow" && body.answer !== "deny")) {
        json(res, 400, { error: "Answer allow or deny." });
        return true;
      }
      try {
        await deps.answerAsk(sessionId, toolUseId, body.answer);
        json(res, 200, {});
      } catch (error) {
        json(res, 502, { error: message(error) });
      }
      return true;
    }

    const stop = /^\/api\/reviews\/([^/]+)\/stop$/.exec(path);
    if (stop !== null) {
      const sessionId = decodeURIComponent(stop[1] ?? "");
      if (!ID.test(sessionId)) {
        json(res, 400, { error: "That is not a conversation's id." });
        return true;
      }
      try {
        await deps.stop(sessionId);
        json(res, 200, {});
      } catch (error) {
        json(res, 502, { error: message(error) });
      }
      return true;
    }

    json(res, 404, { error: "No such route." });
    return true;
  };
}
