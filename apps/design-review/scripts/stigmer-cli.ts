// stigmer-cli.ts: runs the pinned Stigmer CLI against the demo organization,
// from the process's own variables and never the person's CLI configuration.
// `npm run setup` uses it; a review goes through the SDK (`server/reviews.ts`),
// because the CLI cannot ask for structured output.
//
// `--standalone` makes the CLI ignore `~/.stigmer/config.yaml`, and the three
// variables below are the CLI's own for scripts (its `config/resolve.ts`):
// the server, the organization and an admin's API key. The key is passed
// through the environment only: never printed, never written to a file.

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const REQUIRED_ENV = ["STIGMER_SERVER_ADDRESS", "STIGMER_ORG", "STIGMER_API_KEY"] as const;

const cliPath = fileURLToPath(new URL("../node_modules/@stigmer/cli/cli/stigmer.js", import.meta.url));
export const appDir = fileURLToPath(new URL("..", import.meta.url));

/** The variables the CLI needs that the process lacks; empty when it has them all. */
export function missingEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  return REQUIRED_ENV.filter((name) => (env[name] ?? "") === "");
}

/** Exits with a plain sentence when a variable is missing. */
export function requireEnv(): void {
  const missing = missingEnv();
  if (missing.length > 0) {
    console.error(
      `Set ${missing.join(", ")}: the Stigmer server (host:port), the organization's slug, and an admin's API key for it.`,
    );
    process.exit(2);
  }
}

/** The CLI's full argument list for one command: standalone, then the command. */
export function cliArgs(args: readonly string[]): string[] {
  return ["--standalone", ...args];
}

/** Runs one CLI command to its end, its output shown as it comes; returns its exit code. */
export function runCli(args: readonly string[]): number {
  const result = spawnSync(process.execPath, [cliPath, ...cliArgs(args)], { cwd: appDir, stdio: "inherit" });
  return result.status ?? 1;
}
