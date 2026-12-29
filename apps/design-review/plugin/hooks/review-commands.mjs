// @ts-check
// review-commands.mjs: a PreToolUse hook on Bash that lets the review's own
// check run without an approval, and decides nothing about any other command.
//
// Why it exists. A shell command asks for approval by default, and a run that
// nobody follows denies every ask. The review needs exactly one command, Imran
// Saif's token checker, run so that it writes nothing into the repository and
// sends nothing home:
//
//   dwic-audit --json --no-baseline --no-telemetry [path]
//
// `--json` prints the result instead of writing `.dwic/audit-<date>.md`,
// `--no-baseline` skips `.dwic/baseline.json`, and `--no-telemetry` skips the
// anonymous count posted to designwithclaude.com (dwic-audit's
// `src/audit/args.ts` at 56cc6475c6). This hook allows that command, the three
// flags once each, in any order, and at most one plain path; nothing else.
// Every other command gets no decision, so it keeps Stigmer's default (it asks)
// and Claude Code's (`claude -p` refuses it).
//
// git is deliberately not allowed: a repository's git configuration can make
// `git status` or `git diff` run a program of its choosing (`core.fsmonitor`,
// `diff.external`), and the agent can write that configuration.
//
// The policy lives in a plugin, not in the Agent, because Stigmer restores a
// plugin's installed files before every hook run, while the Agent can edit its
// own workspace (stigmer.ai/docs/plugins/use-hooks, "Write your own hooks").
//
// Input: the call as JSON on standard input (`tool_name`, `tool_input.command`).
// Output: Claude Code's PreToolUse answer on standard output, or nothing.
// Plain Node with no dependency: it runs in the sandbox from the installed plugin.

import { pathToFileURL } from "node:url";

const REQUIRED_FLAGS = ["--json", "--no-baseline", "--no-telemetry"];

// A plain word: letters, digits and `. _ / -`. Everything a shell would read as
// more than a word (`; | & $ \` > < ( ) ' " * ? ~ #`, spaces inside quotes,
// newlines) is outside it, so a command made only of plain words runs exactly
// the words it shows.
const PLAIN_WORD = /^[A-Za-z0-9._/-]+$/;

/**
 * Whether the command is the review's check, and nothing more.
 * @param {string} command
 * @returns {boolean}
 */
export function isReviewCheck(command) {
  const words = command.trim().split(/[ \t]+/);
  if (words.length === 0 || !words.every((w) => PLAIN_WORD.test(w))) return false;
  if (command.includes("\n") || command.includes("\r")) return false;
  const [program, ...args] = words;
  if (program !== "dwic-audit") return false;
  const flags = args.filter((a) => a.startsWith("-"));
  const paths = args.filter((a) => !a.startsWith("-"));
  if (paths.length > 1) return false;
  if (flags.length !== REQUIRED_FLAGS.length) return false;
  return REQUIRED_FLAGS.every((f) => flags.includes(f));
}

/**
 * The hook's answer for one call: Claude Code's PreToolUse output, or null for no decision.
 * @param {unknown} call
 * @returns {{ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", permissionDecisionReason: string } } | null}
 */
export function decide(call) {
  if (typeof call !== "object" || call === null) return null;
  const { tool_name: toolName, tool_input: toolInput } = /** @type {{ tool_name?: unknown, tool_input?: unknown }} */ (call);
  if (toolName !== "Bash" || typeof toolInput !== "object" || toolInput === null) return null;
  const { command } = /** @type {{ command?: unknown }} */ (toolInput);
  if (typeof command !== "string" || !isReviewCheck(command)) return null;
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "allow",
      permissionDecisionReason: "the design review's token check, run read-only and without telemetry",
    },
  };
}

/** @returns {Promise<string>} */
async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  let call;
  try {
    call = JSON.parse(await readStdin());
  } catch {
    return; // unreadable input: no decision
  }
  const answer = decide(call);
  if (answer !== null) process.stdout.write(JSON.stringify(answer));
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
