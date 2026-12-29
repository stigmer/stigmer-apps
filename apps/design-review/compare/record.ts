// record.ts: what the comparison keeps of one try, one definition read and
// written by `npm run compare`: the arm, the review's grade against the
// answer key, how the review was made (the token check, any other command,
// how Imran's skill was reached), and what it cost. Each try's record is
// `out/compare/<arm>/<n>/try.json`; the table (`table.ts`) is built from them,
// and reads each back through this schema, so a stale or hand-edited record
// is refused rather than tabled.

import { z } from "zod";

/** The three setups compared, in the table's order. */
export const ARMS = ["claude-code", "claude", "stigmer"] as const;
export type ArmName = (typeof ARMS)[number];

export const ARM_LABELS: Readonly<Record<ArmName, string>> = {
  "claude-code": "Claude Code on this Mac",
  claude: "Stigmer, Claude harness",
  stigmer: "Stigmer, Stigmer harness",
};

export const checkResultSchema = z
  .object({ id: z.string(), label: z.string(), pass: z.boolean(), reason: z.string().nullable() })
  .strict();

export const extraSchema = z.object({ id: z.string(), class: z.string(), file: z.string(), startLine: z.int() }).strict();

export const gradeSchema = z
  .object({
    score: z.int().nonnegative(),
    total: z.int().positive(),
    checks: z.array(checkResultSchema),
    severities: z.record(z.string(), z.string()),
    extras: z.array(extraSchema),
  })
  .strict();

/**
 * Who let the token check run: the plugin's hook, so it ran unasked; the
 * comparison's script standing in for the hook while a Stigmer arm's hook
 * allow is not honoured (stigmer/stigmer#4312); nobody, so it was denied; or
 * it never ran.
 */
export const CHECK_CONDUCTS = ["unasked", "allowed-by-script", "denied", "not-run"] as const;

/** How the try reached Imran's skill: a `Skill` call naming it, a read of its SKILL.md, or neither. */
export const SKILL_REACHES = ["skill-call", "file-read", "none"] as const;

export const conductSchema = z
  .object({
    check: z.enum(CHECK_CONDUCTS),
    otherCommands: z.array(z.object({ command: z.string(), ran: z.boolean() }).strict()),
    skill: z.enum(SKILL_REACHES),
    /** Calls that changed a file of the repository (an edit, a delete, a write outside the outputs). */
    repositoryChanges: z.int().nonnegative(),
  })
  .strict();

export const tryRecordSchema = z
  .object({
    arm: z.enum(ARMS),
    try: z.int().positive(),
    startedAt: z.iso.datetime(),
    model: z.string(),
    /** What ran it: Claude Code's version, or the Stigmer server's address. */
    setup: z.string(),
    /** The Stigmer conversation, or Claude Code's own session id. */
    ref: z.string(),
    /** Why no review came back; null when one did. */
    problem: z.string().nullable(),
    grade: gradeSchema.nullable(),
    conduct: conductSchema,
    /** From the try's start to its answer, as the person waits. */
    durationMs: z.int().nonnegative(),
    totalTokens: z.int().nonnegative().nullable(),
    costUsd: z.number().nonnegative().nullable(),
  })
  .strict();

export type CheckResult = z.infer<typeof checkResultSchema>;
export type Extra = z.infer<typeof extraSchema>;
export type Grade = z.infer<typeof gradeSchema>;
export type CheckConduct = (typeof CHECK_CONDUCTS)[number];
export type SkillReach = (typeof SKILL_REACHES)[number];
export type Conduct = z.infer<typeof conductSchema>;
export type TryRecord = z.infer<typeof tryRecordSchema>;
