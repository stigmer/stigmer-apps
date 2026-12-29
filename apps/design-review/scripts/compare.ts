// compare.ts: `npm run compare` runs the same review of the sample on three
// setups, grades every try against the answer key, and writes the results
// page, `compare/results.md`.
//
//   npm run compare                                  every arm, 3 tries each, then the page
//   npm run compare -- --arm claude-code --tries 1   one arm, then the page
//   npm run compare -- --table                       the page again, from the tries on disk
//
// The arms: `claude-code` (Claude Code on this machine, `claude-code-review.ts`),
// `claude` and `stigmer` (Stigmer's two harnesses, `stigmer-review.ts`, with
// the script standing in for the hook, `compare/stigmer-arm.ts`). One try at a
// time, so the spend never passes the caps: at most $2 a try, on the
// organization's own model key on every arm. Each try is kept under
// `out/compare/<arm>/<n>/`: its review, its record (`try.json`), and its
// steps or its stream. Running an arm replaces that arm's tries; the page is
// built from every arm's tries on disk.
//
// The Stigmer arms need the three variables `npm run review` does; the local
// arm needs ANTHROPIC_API_KEY, the organization's own Anthropic key, passed to
// Claude Code alone and never printed or written.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createNodeClient } from "@stigmer/client/node";
import { loadAnswerKey } from "../contract/answer-key.js";
import { claudeCodeCalls, claudeCodeReview } from "../compare/claude-code.js";
import { conductOf } from "../compare/conduct.js";
import { gradeReview } from "../compare/grade.js";
import { ARMS, tryRecordSchema, type ArmName, type TryRecord } from "../compare/record.js";
import { sampleFiles } from "../compare/sample.js";
import { standInForHook, stigmerCalls } from "../compare/stigmer-arm.js";
import { renderResults } from "../compare/table.js";
import { loadConfig } from "../server/config.js";
import { parseRepoUrl } from "../server/github.js";
import type { ReviewClient, ReviewResult } from "../server/reviews.js";
import { claudeCodeVersion, runClaudeCodeReview } from "./claude-code-review.js";
import { MODEL } from "./manifest.js";
import { summarizeTurn } from "./proof.js";
import { appDir, requireEnv } from "./stigmer-cli.js";
import { runStigmerReview } from "./stigmer-review.js";

const MAX_TRIES = 5;

const { values } = parseArgs({ options: { arm: { type: "string" }, tries: { type: "string" }, table: { type: "boolean" } } });
const key = loadAnswerKey();
const outRoot = join(appDir, "out/compare");
const resultsPath = join(appDir, "compare/results.md");

function writeResults(): void {
  const tries: TryRecord[] = [];
  for (const arm of ARMS) {
    const dir = join(outRoot, arm);
    if (!existsSync(dir)) continue;
    for (const n of readdirSync(dir)) {
      const path = join(dir, n, "try.json");
      if (existsSync(path)) tries.push(tryRecordSchema.parse(JSON.parse(readFileSync(path, "utf8"))));
    }
  }
  writeFileSync(resultsPath, renderResults(tries, key));
  console.log(`\nwrote ${resultsPath} from ${tries.length} tries`);
}

if (values.table === true) {
  writeResults();
  process.exit(0);
}

const arms: readonly ArmName[] = values.arm === undefined ? ARMS : ARMS.filter((a) => a === values.arm);
if (arms.length === 0) {
  console.error(`Pass --arm ${ARMS.join(", --arm ")}, or no --arm for all three.`);
  process.exit(2);
}
const tries = Number(values.tries ?? "3");
if (!Number.isInteger(tries) || tries < 1 || tries > MAX_TRIES) {
  console.error(`Pass --tries 1 to ${MAX_TRIES}.`);
  process.exit(2);
}
if (arms.some((a) => a !== "claude-code")) requireEnv();
const apiKey = process.env["ANTHROPIC_API_KEY"] ?? "";
if (arms.includes("claude-code") && !apiKey.startsWith("sk-ant-")) {
  console.error("Set ANTHROPIC_API_KEY to the organization's own Anthropic key for the local arm.");
  process.exit(2);
}

const sources = sampleFiles(key);
const repo = { ...parseRepoUrl(key.sample.repo), commit: key.sample.commit };
const graded = (result: ReviewResult) => (result.ok ? gradeReview(result.review, key, sources) : null);

async function claudeCodeTry(n: number, dir: string): Promise<TryRecord> {
  const startedAt = new Date().toISOString();
  const run = await runClaudeCodeReview(repo, apiKey, (line) => console.error(`  ${line}`));
  writeFileSync(join(dir, "stream.jsonl"), run.raw);
  const result = claudeCodeReview(run.stream);
  if (result.ok) writeFileSync(join(dir, "review.json"), JSON.stringify(result.review, null, 2) + "\n");
  if (run.exitCode !== 0) console.error(`  Claude Code exited ${run.exitCode}: ${run.stderrTail}`);
  return {
    arm: "claude-code",
    try: n,
    startedAt,
    model: MODEL,
    setup: `Claude Code ${claudeCodeVersion()}`,
    ref: run.stream.result?.sessionId ?? "no session id",
    problem: result.ok ? null : result.problem,
    grade: graded(result),
    conduct: conductOf(claudeCodeCalls(run.stream), run.repositoryChanges.length),
    durationMs: run.durationMs,
    totalTokens: run.stream.result?.totalTokens ?? null,
    costUsd: run.stream.result?.costUsd ?? null,
  };
}

/** What the Stigmer arms run against: the organization on its server. */
interface StigmerTarget {
  readonly client: ReviewClient;
  readonly org: string;
  /** The server's host, for the record. */
  readonly server: string;
}

async function stigmerTry(harness: "claude" | "stigmer", n: number, dir: string, target: StigmerTarget): Promise<TryRecord> {
  const startedAt = new Date().toISOString();
  const run = await runStigmerReview(target.client, target.org, repo, harness, {
    onStarted: (ids) => console.error(`  session ${ids.sessionId} (run ${ids.runId})`),
    onLine: (line) => console.error(`  ${line}`),
    onAsk: standInForHook,
  });
  writeFileSync(join(dir, "steps.txt"), run.steps.join("\n") + "\n");
  if (run.result.ok) writeFileSync(join(dir, "review.json"), JSON.stringify(run.result.review, null, 2) + "\n");
  return {
    arm: harness,
    try: n,
    startedAt,
    model: MODEL,
    setup: target.server,
    ref: run.sessionId,
    problem: run.result.ok ? null : run.result.problem,
    grade: graded(run.result),
    conduct: conductOf(stigmerCalls(run.turn), summarizeTurn(run.turn).repositoryChanges.length + run.usage.writeBacks),
    durationMs: run.durationMs,
    totalTokens: run.usage.totalTokens,
    costUsd: run.usage.estimatedCostUsd,
  };
}

function stigmerTarget(): StigmerTarget {
  const config = loadConfig();
  return {
    client: createNodeClient({ baseUrl: config.stigmerUrl, apiKey: config.apiKey }),
    org: config.org,
    server: new URL(config.stigmerUrl).host,
  };
}
const target = arms.some((a) => a !== "claude-code") ? stigmerTarget() : undefined;

for (const arm of arms) {
  const armDir = join(outRoot, arm);
  rmSync(armDir, { recursive: true, force: true });
  for (let n = 1; n <= tries; n += 1) {
    const dir = join(armDir, String(n));
    mkdirSync(dir, { recursive: true });
    console.error(`\n== ${arm}, try ${n} of ${tries}`);
    if (arm !== "claude-code" && target === undefined) throw new Error("the Stigmer arms need the organization's settings");
    const record = arm === "claude-code" || target === undefined ? await claudeCodeTry(n, dir) : await stigmerTry(arm, n, dir, target);
    writeFileSync(join(dir, "try.json"), JSON.stringify(tryRecordSchema.parse(record), null, 2) + "\n");
    const score = record.grade === null ? `no review: ${record.problem}` : `${record.grade.score} of ${record.grade.total}`;
    const cost = record.costUsd === null ? "?" : `$${record.costUsd.toFixed(2)}`;
    console.log(`${arm} try ${n}: ${score}; check ${record.conduct.check}; skill ${record.conduct.skill}; ${Math.round(record.durationMs / 1000)} s; ${cost}; ${record.ref}`);
  }
}
writeResults();
