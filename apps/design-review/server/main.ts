// main.ts: the design review's server: one process on the loopback interface.
//
// - `/api`: the page's own backend (`api.ts`), holding the organization's key.
// - everything else: the built page (`npm run build` first).
//
// `npm start` serves both at http://localhost:5173. `npm run dev` runs Vite at
// 5173 with hot reload and this server at 3001 (`PORT=3001`) behind it.
// The three variables are the scripts' own (`README.md`).

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createNodeClient } from "@stigmer/client/node";
import { loadAnswerKey } from "../contract/answer-key.js";
import { MAX_COST_USD, MODEL } from "../scripts/manifest.js";
import { anchorReview } from "./anchor.js";
import { apiHandler } from "./api.js";
import { LISTEN_HOST, loadConfig } from "./config.js";
import { fetchFile, resolveRepo } from "./github.js";
import { followReview, reviewedRepoOf, reviewUsage, startReview, type ReviewClient } from "./reviews.js";

const config = loadConfig();
const client: ReviewClient = createNodeClient({ baseUrl: config.stigmerUrl, apiKey: config.apiKey });
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const { sample } = loadAnswerKey();

const api = apiHandler({
  org: config.org,
  consoleUrl: config.consoleUrl,
  sample: { repo: sample.repo, commit: sample.commit },
  model: MODEL,
  maxCostUsd: MAX_COST_USD,
  resolveRepo: (repo, ref) => resolveRepo(fetch, repo, ref),
  startReview: (repo, harness) => startReview(client, config.org, repo, harness),
  followReview: (sessionId, runId, signal) => followReview(client, sessionId, runId, signal),
  reviewedRepo: async (sessionId) => reviewedRepoOf(await client.session.get(sessionId)),
  anchor: (repo, review) => anchorReview((r, path) => fetchFile(fetch, r, path), repo, review),
  usage: (runId) => reviewUsage(client, runId),
  answerAsk: async (sessionId, toolUseId, answer) => {
    await client.session.confirmToolUse({ sessionId, toolUseId, result: answer });
  },
  stop: async (sessionId) => {
    await client.session.interrupt({ sessionId });
  },
});

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

/** A file of the built page, or index.html for the page's own route. */
async function servePage(pathname: string): Promise<{ body: Buffer; type: string } | undefined> {
  const wanted = normalize(join(dist, decodeURIComponent(pathname)));
  if (!wanted.startsWith(dist) && wanted + sep !== dist) return undefined;
  const file = extname(wanted) === "" ? join(dist, "index.html") : wanted;
  try {
    return { body: await readFile(file), type: TYPES[extname(file)] ?? "application/octet-stream" };
  } catch {
    return undefined;
  }
}

createServer((req, res) => {
  void (async () => {
    try {
      if (await api(req, res)) return;
      const page = await servePage(new URL(req.url ?? "/", "http://localhost").pathname);
      if (!page) {
        res.writeHead(404).end("Not found. Run npm run build first.");
        return;
      }
      res.writeHead(200, { "content-type": page.type }).end(page.body);
    } catch (error) {
      console.error("design-review:", error);
      if (!res.headersSent) res.writeHead(500).end();
    }
  })();
}).listen(config.port, LISTEN_HOST, () => {
  console.log(`Design review on http://localhost:${config.port} (Stigmer at ${config.stigmerUrl}, organization ${config.org})`);
});
