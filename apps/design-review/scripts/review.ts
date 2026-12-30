// review.ts: `npm run review -- --harness stigmer|claude` runs the design
// reviewer once on the sample repository, on one harness, and proves what it did.
//
// It takes the page's own path (`server/reviews.ts`): one run through the SDK
// whose structured-output schema is the review's wire schema, followed by
// folding the conversation's log. The CLI has no way to ask for structured
// output, so the script no longer runs it. The sample is pinned by the answer
// key (repository and commit); the model is passed on every run, because a
// conversation on the other harness drops the Agent's model and keeps only its
// limits (stigmer.ai/docs/agents, "Harnesses and versions"), and the comparison
// must run one model on every arm.
//
// Nobody answers an ask here, so one is denied at once, as an unattended run's
// is, and the proof fails on it. What the run left is kept under
// `out/<harness>/`: the review, the steps, the run's usage and `summary.json`.

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { Turn } from "@stigmer/client";
import { createNodeClient } from "@stigmer/client/node";
import { loadAnswerKey } from "../contract/answer-key.js";
import { loadConfig } from "../server/config.js";
import { parseRepoUrl } from "../server/github.js";
import {
  followReview,
  HARNESSES,
  reviewOutcome,
  reviewUsage,
  startReview,
  type ReviewClient,
  type ReviewResult,
} from "../server/reviews.js";
import { MODEL } from "./manifest.js";
import { proofFailures, summarizeTurn } from "./proof.js";
import { appDir, requireEnv } from "./stigmer-cli.js";

const UNATTENDED = "Nobody is here to answer: this review runs unattended.";

const { values } = parseArgs({ options: { harness: { type: "string" } } });
const harness = HARNESSES.find((h) => h === values.harness);
if (harness === undefined) {
  console.error(`Pass --harness ${HARNESSES.join(" or --harness ")}.`);
  process.exit(2);
}
requireEnv();
const config = loadConfig();
const client: ReviewClient = createNodeClient({ baseUrl: config.stigmerUrl, apiKey: config.apiKey });

const { sample } = loadAnswerKey();
const repo = { ...parseRepoUrl(sample.repo), commit: sample.commit };
const outDir = `${appDir}out/${harness}`;
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const started = Date.now();
const { sessionId, runId } = await startReview(client, config.org, repo, harness);
console.error(`Session: ${sessionId} (run ${runId}, ${harness} harness, ${MODEL})`);

const steps: string[] = [];
let ended: ReviewResult | undefined;
let turn: Turn | undefined;
for await (const event of followReview(client, sessionId, runId)) {
  if (event.type === "step") {
    if (event.state !== "running") {
      steps.push(`${event.state}: ${event.text}`);
      console.error(`  ${event.text}${event.state === "completed" ? "" : ` (${event.state})`}`);
    }
  } else if (event.type === "ask") {
    console.error(`  asked: ${event.text}; denied, as an unattended run's ask is`);
    await client.session.confirmToolUse({ sessionId, toolUseId: event.toolUseId, result: "deny", denyMessage: UNATTENDED });
  } else {
    ended = reviewOutcome(event.outcome);
    turn = event.outcome.turn;
  }
}
const durationMs = Date.now() - started;
if (ended === undefined || turn === undefined) throw new Error("the follow ended before the turn did");

const usage = await reviewUsage(client, runId);
const summary = summarizeTurn(turn);
const failures = proofFailures(summary, ended.ok ? null : ended.problem, usage.writeBacks);
if (ended.ok) writeFileSync(`${outDir}/review.json`, JSON.stringify(ended.review, null, 2) + "\n");
writeFileSync(`${outDir}/steps.txt`, steps.join("\n") + "\n");
writeFileSync(
  `${outDir}/summary.json`,
  JSON.stringify(
    {
      harness,
      model: MODEL,
      sample,
      sessionId,
      runId,
      usage,
      durationMs,
      toolCalls: summary.toolCalls,
      checkRuns: summary.checkRuns,
      asks: summary.asks,
      denials: summary.denials,
      repositoryChanges: summary.repositoryChanges,
      findings: ended.ok
        ? ended.review.findings.map((f) => ({ id: f.id, class: f.class, severity: f.severity, file: f.file, startLine: f.startLine, action: f.action }))
        : null,
      failures,
    },
    null,
    2,
  ) + "\n",
);

console.log(`\n== ${harness}: ${Math.round(durationMs / 1000)} s, ${summary.toolCalls.length} tool calls, session ${sessionId}`);
console.log(`run ${runId}: model ${usage.model ?? "?"}, ${usage.totalTokens ?? "?"} tokens, about $${usage.estimatedCostUsd?.toFixed(4) ?? "?"}`);
if (ended.ok) {
  const { review } = ended;
  console.log(`check: ${review.audit.tool} -> ${review.audit.summary} (${review.audit.errors} errors)`);
  for (const f of review.findings) console.log(`  ${f.severity.padEnd(8)} ${f.class.padEnd(20)} ${f.file}:${f.startLine}  ${f.id} (${f.action})`);
  console.log(`  skipped: ${review.skipped.length}`);
}
console.log(`review, steps and summary: ${outDir}`);
if (failures.length > 0) {
  console.error(`\nNot proven:\n${failures.map((f) => `- ${f}`).join("\n")}`);
  process.exit(1);
}
console.log("Proven: the structured output matches the contract, the check ran without an ask, nothing was asked or denied, and the repository was not changed.");
