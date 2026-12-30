// eval.ts: `npm run eval` keeps the answer key on Stigmer as an eval and runs
// it on the design reviewer, on both of Stigmer's harnesses.
//
//   npm run eval -- --push [--dry-run]           build out/eval and push it as the Eval design-review-sample
//   npm run eval -- --runs 3 --max-cost-usd 15   run it on the Agent, on both harnesses, at the one model
//
// The folder is built from the key, the vendored sample and the wire schema
// at every push (`compare/eval-folder.ts`), so the repository holds one copy
// of each; pushing an unchanged folder changes nothing. It is pushed with
// `--no-gitignore`, since `out/` is ignored here. The run names the case's
// shell and write tools in `--allow-tools`: a try gets only the tools its case
// and that flag grant, within the Agent's own, and on a server where a case's
// own list grants only the read-only tools the review could neither run its
// check nor save `review.json` (seen on demo, 2026-12-29). The eval's conduct
// graders hold it to the one command either way. A run's result document is
// kept at `out/eval-run.json`. Who can edit the Agent can run it, here or
// from the console.

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { loadAnswerKey } from "../contract/answer-key.js";
import { reviewWireSchema } from "../contract/review.js";
import { EVAL_SLUG, evalFolder } from "../compare/eval-folder.js";
import { sampleFiles } from "../compare/sample.js";
import { parseRepoUrl } from "../server/github.js";
import { reviewMessage } from "../server/reviews.js";
import { AGENT_SLUG, MODEL } from "./manifest.js";
import { appDir, requireEnv, runCli } from "./stigmer-cli.js";

const { values } = parseArgs({
  options: {
    push: { type: "boolean" },
    "dry-run": { type: "boolean" },
    runs: { type: "string" },
    "max-cost-usd": { type: "string" },
  },
});

const folder = join(appDir, "out/eval");

/** The Stigmer CLI's arguments to push the built folder. */
function pushArgs(dryRun: boolean): string[] {
  return ["push", "eval", folder, "--name", EVAL_SLUG, "--visibility", "org", "--no-gitignore", ...(dryRun ? ["--dry-run"] : [])];
}

/** The Stigmer CLI's arguments to run the Eval on the Agent, on both harnesses at the one model. */
function runArgs(runs: number, maxCostUsd: number): string[] {
  return [
    "eval",
    "run",
    "--agent",
    AGENT_SLUG,
    "--eval",
    EVAL_SLUG,
    "--model",
    `stigmer/${MODEL}`,
    "--model",
    `claude/${MODEL}`,
    "--allow-tools",
    "Bash",
    "Write",
    "--runs",
    String(runs),
    "--max-cost-usd",
    String(maxCostUsd),
    "--json",
    join(appDir, "out/eval-run.json"),
  ];
}

requireEnv();
if (values.push === true) {
  const key = loadAnswerKey();
  const repo = { ...parseRepoUrl(key.sample.repo), commit: key.sample.commit };
  rmSync(folder, { recursive: true, force: true });
  const files = evalFolder({ key, sample: sampleFiles(key), message: reviewMessage(repo), schema: reviewWireSchema() });
  for (const [path, text] of Object.entries(files)) {
    const target = join(folder, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text, { mode: path.endsWith(".sh") ? 0o755 : 0o644 });
  }
  console.error(`built ${folder}: ${Object.keys(files).length} files`);
  process.exit(runCli(pushArgs(values["dry-run"] === true)));
}

const runs = Number(values.runs ?? "1");
const maxCostUsd = Number(values["max-cost-usd"] ?? "5");
if (!Number.isInteger(runs) || runs < 1 || runs > 10 || !Number.isFinite(maxCostUsd) || maxCostUsd <= 0 || maxCostUsd > 20) {
  console.error("Pass --runs 1 to 10 and --max-cost-usd above 0 and at most 20, or --push.");
  process.exit(2);
}
const code = runCli(runArgs(runs, maxCostUsd));
console.error(`result document: ${join(appDir, "out/eval-run.json")} (exit ${code})`);
process.exit(code);
