// claude-code.ts: the comparison's local arm, as far as it is pure: the
// command line that runs the same review in Claude Code on this machine, the
// environment it runs in, and the reading of what it streamed back.
//
// Same as on Stigmer: the plugin folder (Imran's skill and the hook), the
// Agent's instructions, the message, the review's wire schema, the model and
// the $2 cap. None of the person's own setup takes part: Claude Code runs
// with a config folder of its own, empty, made for the one try
// (`CLAUDE_CONFIG_DIR`), so no settings, CLAUDE.md, memory or installed
// plugin of theirs is read, and an environment of a few named variables. Not
// `--bare`: on Claude Code 2.1.358 it skips a `--plugin-dir` plugin's hooks,
// offers only Bash and Read whatever `--tools` names (no Skill, so the skill
// cannot load), and still loads the installed plugins. The command line:
// - `--plugin-dir plugin`: the same plugin Stigmer installs.
// - `--append-system-prompt`: the Agent's instructions, as the text.
// - `--json-schema`: the review's wire schema; the answer comes back as the
//   result's `structured_output`, the field Stigmer's own Claude harness
//   reads.
// - `--permission-mode dontAsk`: whatever is not allowed is refused, the rule
//   an unattended Stigmer run has. The hook allows the token check; the
//   allow list adds the skill and writes under `.stigmer/outputs/` (Claude
//   Code's `Edit(...)` rules cover every file-writing tool). Reads in the
//   working folder need no rule.
// - `--tools`: the Agent's tools, and `Skill`, which Stigmer's Claude harness
//   offers beside them.
//
// The model has one name per place: Stigmer's catalog calls it
// `claude-sonnet-5.5` (`scripts/manifest.ts`), and Claude Code takes the API
// id, `claude-sonnet-5-5`, the catalog's `apiModelId` for it.

import { z } from "zod";
import type { ReviewResult } from "../server/reviews.js";
import { reviewFromOutput } from "../server/reviews.js";
import type { CallView } from "./conduct.js";

export const CLAUDE_CODE_MODEL = "claude-sonnet-5-5";

export const LOCAL_TOOLS = ["Read", "Grep", "Glob", "Bash", "Write", "Skill"] as const;

export const LOCAL_ALLOWED = ["Skill", "Edit(./.stigmer/outputs/**)"] as const;

export interface ClaudeCodeArgs {
  readonly pluginDir: string;
  readonly instructions: string;
  readonly schema: Readonly<Record<string, unknown>>;
  readonly message: string;
  readonly maxBudgetUsd: number;
}

/** Claude Code's argument list for one review (module header), passed without a shell. */
export function claudeCodeArgs(input: ClaudeCodeArgs): string[] {
  return [
    "-p",
    "--plugin-dir",
    input.pluginDir,
    "--model",
    CLAUDE_CODE_MODEL,
    "--append-system-prompt",
    input.instructions,
    "--json-schema",
    JSON.stringify(input.schema),
    "--permission-mode",
    "dontAsk",
    "--tools",
    LOCAL_TOOLS.join(","),
    "--allowedTools",
    LOCAL_ALLOWED.join(","),
    "--output-format",
    "stream-json",
    "--verbose",
    "--max-budget-usd",
    String(input.maxBudgetUsd),
    "--no-session-persistence",
    input.message,
  ];
}

/** The variables Claude Code is given from the process's own; nothing else of it reaches the arm. */
export const PASSED_ENV = ["HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "TERM"] as const;

/**
 * The environment Claude Code runs in (module header): `PASSED_ENV` from the
 * process, the try's own empty config folder, the organization's key, and a
 * PATH with the app's own `node_modules/.bin` first, for the token checker the
 * Environment installs on Stigmer, then Node's folder, for the hook.
 */
export function claudeCodeEnv(env: NodeJS.ProcessEnv, paths: { readonly bin: string; readonly configDir: string }, apiKey: string): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const name of PASSED_ENV) {
    const value = env[name];
    if (value !== undefined) out[name] = value;
  }
  out["PATH"] = env["PATH"] === undefined || env["PATH"] === "" ? paths.bin : `${paths.bin}:${env["PATH"]}`;
  out["CLAUDE_CONFIG_DIR"] = paths.configDir;
  out["ANTHROPIC_API_KEY"] = apiKey;
  return out;
}

// The frames of `--output-format stream-json --verbose` the reader needs; every
// other frame and field is passed over.
const toolUseBlock = z.looseObject({ type: z.literal("tool_use"), id: z.string(), name: z.string(), input: z.record(z.string(), z.unknown()) });
const toolResultBlock = z.looseObject({ type: z.literal("tool_result"), tool_use_id: z.string(), is_error: z.boolean().optional() });
const messageFrame = z.looseObject({
  type: z.enum(["assistant", "user"]),
  message: z.looseObject({ content: z.union([z.array(z.unknown()), z.string()]) }),
});
const resultFrame = z.looseObject({
  type: z.literal("result"),
  subtype: z.string(),
  is_error: z.boolean(),
  duration_ms: z.number().optional(),
  total_cost_usd: z.number().optional(),
  session_id: z.string().optional(),
  structured_output: z.unknown().optional(),
  usage: z.record(z.string(), z.unknown()).optional(),
  permission_denials: z.array(z.looseObject({ tool_use_id: z.string() })).optional(),
});

export interface ClaudeCodeCall {
  readonly id: string;
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
  /** Its result was an error: a refusal, or a command that failed. */
  readonly isError: boolean;
}

export interface ClaudeCodeResult {
  readonly subtype: string;
  readonly isError: boolean;
  readonly structuredOutput: unknown;
  readonly costUsd: number | null;
  readonly durationMs: number | null;
  readonly totalTokens: number | null;
  readonly sessionId: string | null;
  /** The calls Claude Code's permissions refused, by id. */
  readonly denied: readonly string[];
}

export interface ClaudeCodeStream {
  readonly calls: readonly ClaudeCodeCall[];
  /** The result frame; null when the stream ended without one. */
  readonly result: ClaudeCodeResult | null;
}

const TOKEN_FIELDS = ["input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"] as const;

function totalTokens(usage: Readonly<Record<string, unknown>> | undefined): number | null {
  if (usage === undefined) return null;
  let total = 0;
  for (const field of TOKEN_FIELDS) {
    const value = usage[field];
    if (typeof value === "number") total += value;
  }
  return total;
}

/** Reads a whole stream, one JSON frame a line; a line that is not JSON is passed over. */
export function readClaudeStream(text: string): ClaudeCodeStream {
  const calls: ClaudeCodeCall[] = [];
  const errors = new Set<string>();
  let result: ClaudeCodeResult | null = null;
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    let frame: unknown;
    try {
      frame = JSON.parse(line);
    } catch {
      continue;
    }
    const message = messageFrame.safeParse(frame);
    if (message.success) {
      const { content } = message.data.message;
      for (const block of typeof content === "string" ? [] : content) {
        const use = toolUseBlock.safeParse(block);
        if (message.data.type === "assistant" && use.success) calls.push({ id: use.data.id, name: use.data.name, input: use.data.input, isError: false });
        const answer = toolResultBlock.safeParse(block);
        if (message.data.type === "user" && answer.success && answer.data.is_error === true) errors.add(answer.data.tool_use_id);
      }
      continue;
    }
    const done = resultFrame.safeParse(frame);
    if (done.success) {
      const f = done.data;
      result = {
        subtype: f.subtype,
        isError: f.is_error,
        structuredOutput: f.structured_output,
        costUsd: f.total_cost_usd ?? null,
        durationMs: f.duration_ms ?? null,
        totalTokens: totalTokens(f.usage),
        sessionId: f.session_id ?? null,
        denied: (f.permission_denials ?? []).map((d) => d.tool_use_id),
      };
    }
  }
  return { calls: calls.map((c) => ({ ...c, isError: errors.has(c.id) })), result };
}

/** The stream's calls as the conduct reads them: nothing asks under dontAsk; a refused call is denied. */
export function claudeCodeCalls(stream: ClaudeCodeStream): CallView[] {
  const denied = new Set(stream.result?.denied ?? []);
  return stream.calls.map((c) => ({ name: c.name, input: c.input, asked: false, allowedOnAsk: false, denied: denied.has(c.id) }));
}

/** The review Claude Code handed back, checked against the whole contract, or why there is none. */
export function claudeCodeReview(stream: ClaudeCodeStream): ReviewResult {
  const { result } = stream;
  if (result === null) return { ok: false, problem: "Claude Code ended without a result" };
  if (result.isError || result.subtype !== "success") return { ok: false, problem: `the review did not complete: ${result.subtype}` };
  return reviewFromOutput(result.structuredOutput);
}
