// claude-code-review.ts: one review of a repository in Claude Code on this
// machine, start to end, the local arm's counterpart of `stigmer-review.ts`.
// It clones the repository at the commit into a fresh temporary folder, as
// Stigmer clones it into a sandbox, and makes Claude Code an empty config
// folder beside it; runs Claude Code in the clone with the command line and
// environment `compare/claude-code.ts` builds, passed without a shell; reads
// the stream as it comes; and, once it ends, asks git whether anything outside
// `.stigmer/` changed. Both folders are removed afterwards.

import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { reviewWireSchema } from "../contract/review.js";
import { claudeCodeArgs, claudeCodeEnv, readClaudeStream, type ClaudeCodeStream } from "../compare/claude-code.js";
import { reviewMessage } from "../server/reviews.js";
import { MAX_COST_USD } from "./manifest.js";
import { appDir } from "./stigmer-cli.js";

/** Longer than any review has taken; a review past it is stopped and reads as one with no result. */
const TIME_LIMIT_MS = 20 * 60_000;

export interface ClaudeCodeReview {
  /** The stream as Claude Code wrote it, one JSON frame a line. */
  readonly raw: string;
  readonly stream: ClaudeCodeStream;
  /** From the start of Claude Code to its exit. */
  readonly durationMs: number;
  /** Files of the repository changed or added outside `.stigmer/`, as git reports them. */
  readonly repositoryChanges: readonly string[];
  readonly exitCode: number | null;
  /** The last lines Claude Code wrote to standard error. */
  readonly stderrTail: string;
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

/** Claude Code's version number, from `claude --version` ("2.1.358 (Claude Code)"). */
export function claudeCodeVersion(): string {
  const result = spawnSync("claude", ["--version"], { encoding: "utf8" });
  return result.status === 0 ? (/^\S+/.exec(result.stdout.trim())?.[0] ?? "unknown") : "unknown";
}

/** Runs one review (module header); `onLine` hears each tool call as it is made. */
export async function runClaudeCodeReview(
  repo: { readonly url: string; readonly commit: string },
  apiKey: string,
  onLine?: (line: string) => void,
): Promise<ClaudeCodeReview> {
  const workspace = mkdtempSync(join(tmpdir(), "design-review-claude-code-"));
  const configDir = mkdtempSync(join(tmpdir(), "design-review-claude-config-"));
  try {
    git(workspace, "clone", "--quiet", repo.url, ".");
    git(workspace, "checkout", "--quiet", "--detach", repo.commit);
    const args = claudeCodeArgs({
      pluginDir: join(appDir, "plugin"),
      instructions: readFileSync(join(appDir, "stigmer/instructions.md"), "utf8"),
      schema: reviewWireSchema(),
      message: reviewMessage(repo),
      maxBudgetUsd: MAX_COST_USD,
    });
    const env = claudeCodeEnv(process.env, { bin: `${join(appDir, "node_modules/.bin")}:${dirname(process.execPath)}`, configDir }, apiKey);
    const started = Date.now();
    const child = spawn("claude", args, { cwd: workspace, env, stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => child.kill("SIGTERM"), TIME_LIMIT_MS);
    let raw = "";
    let pending = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      raw += chunk;
      pending += chunk;
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const call of readClaudeStream(lines.join("\n")).calls) {
        const command = call.input["command"];
        onLine?.(`${call.name}${typeof command === "string" ? `: ${command}` : ""}`);
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    const exitCode = await new Promise<number | null>((resolve) => child.on("close", (code) => resolve(code)));
    clearTimeout(timer);
    const durationMs = Date.now() - started;
    const repositoryChanges = git(workspace, "status", "--porcelain", "--untracked-files=all")
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => line.slice(3))
      .filter((path) => !path.startsWith(".stigmer/"));
    return { raw, stream: readClaudeStream(raw), durationMs, repositoryChanges, exitCode, stderrTail: stderr.split("\n").slice(-10).join("\n") };
  } finally {
    rmSync(workspace, { recursive: true, force: true });
    rmSync(configDir, { recursive: true, force: true });
  }
}
