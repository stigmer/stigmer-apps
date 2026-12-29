// review.ts: `npm run review -- --harness stigmer|claude` runs the design
// reviewer once on the sample repository, on one harness, and proves what it did.
//
// The sample is pinned by the answer key (repository and commit); the model is
// passed on the command line too, because a conversation started on the other
// harness drops the Agent's model and keeps only its limits
// (stigmer.ai/docs/agents, "Harnesses and versions"), and the comparison must
// run one model on every arm. Everything the run left is kept under
// `out/<harness>/`: the event lines, the CLI's messages, the saved files, the
// run and its usage as the server reports them, and `summary.json`.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadAnswerKey } from "../contract/answer-key.js";
import { reviewSchema, type Review } from "../contract/review.js";
import { AGENT_SLUG, MODEL } from "./manifest.js";
import { findFile, proofFailures, runFactsFrom, sessionIdFrom, summarizeEvents } from "./proof.js";
import { appDir, readCli, requireEnv, streamCli } from "./stigmer-cli.js";

const { values } = parseArgs({ options: { harness: { type: "string" } } });
const harness = values.harness;
if (harness !== "stigmer" && harness !== "claude") {
  console.error("Pass --harness stigmer or --harness claude.");
  process.exit(2);
}
requireEnv();

const { sample } = loadAnswerKey();
const outDir = `${appDir}out/${harness}`;
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const message = `Review the repository in your workspace: ${sample.repo} at commit ${sample.commit}.`;
let events = "";
let messages = "";
const started = Date.now();
const code = await streamCli(
  [
    "run", AGENT_SLUG,
    "-w", sample.repo, "--commit", sample.commit,
    "--harness", harness, "--model", MODEL,
    "--download", `${outDir}/files`,
    "-o", "json",
    "-m", message,
  ],
  (chunk) => {
    events += chunk;
  },
  (chunk) => {
    messages += chunk;
    process.stderr.write(chunk);
  },
);
const durationMs = Date.now() - started;
writeFileSync(`${outDir}/events.ndjson`, events);
writeFileSync(`${outDir}/cli.log`, messages);

const summary = summarizeEvents(events);

let review: Review | null = null;
let reviewProblem: string | null = null;
const reviewPath = findFile(`${outDir}/files`, "review.json");
if (reviewPath === null) {
  reviewProblem = "the run saved no review.json";
} else {
  try {
    const parsed = reviewSchema.safeParse(JSON.parse(readFileSync(reviewPath, "utf8")));
    if (parsed.success) review = parsed.data;
    else reviewProblem = `review.json does not match the contract: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`;
  } catch (error) {
    reviewProblem = `review.json is not JSON: ${String(error)}`;
  }
}

// The run as the server reports it: the newest of the agent's runs is this one.
const runs = readCli(["list", "runs", "--agent", AGENT_SLUG, "--limit", "1", "-o", "json"]);
writeFileSync(`${outDir}/run.json`, runs.stdout);
const sessionId = sessionIdFrom(messages);
const run = sessionId === undefined ? null : runFactsFrom(runs.stdout, sessionId);
if (sessionId !== undefined) writeFileSync(`${outDir}/usage.json`, readCli(["usage", "session", sessionId, "-o", "json"]).stdout);

const failures = code === 0 ? proofFailures(summary, reviewProblem) : [`the turn did not complete (exit ${code})`, ...proofFailures(summary, reviewProblem)];
writeFileSync(
  `${outDir}/summary.json`,
  JSON.stringify(
    {
      harness,
      model: MODEL,
      sample,
      sessionId: sessionId ?? null,
      run,
      durationMs,
      exitCode: code,
      toolCalls: summary.toolCalls,
      checkRuns: summary.checkRuns,
      asks: summary.asks,
      denials: summary.denials,
      findings: review?.findings.map((f) => ({ id: f.id, class: f.class, severity: f.severity, file: f.file, startLine: f.startLine, action: f.action })) ?? null,
      failures,
    },
    null,
    2,
  ) + "\n",
);

console.log(`\n== ${harness}: ${Math.round(durationMs / 1000)} s, ${summary.toolCalls.length} tool calls, session ${sessionId ?? "unknown"}`);
console.log(
  run === null
    ? "run: not found in the agent's newest run"
    : `run ${run.runId}: ${run.phase ?? "?"}, model ${run.model ?? "?"}, ${run.totalTokens ?? "?"} tokens, about $${run.estimatedCostUsd?.toFixed(4) ?? "?"}`,
);
if (review !== null) {
  console.log(`check: ${review.audit.tool} -> ${review.audit.summary} (${review.audit.errors} errors)`);
  for (const f of review.findings) console.log(`  ${f.severity.padEnd(8)} ${f.class.padEnd(20)} ${f.file}:${f.startLine}  ${f.id} (${f.action})`);
  console.log(`  skipped: ${review.skipped.length}`);
}
console.log(`run, usage and events: ${outDir}`);
if (failures.length > 0) {
  console.error(`\nNot proven:\n${failures.map((f) => `- ${f}`).join("\n")}`);
  process.exit(1);
}
console.log("Proven: review.json matches the contract, the check ran without an ask, and nothing was asked or denied.");
