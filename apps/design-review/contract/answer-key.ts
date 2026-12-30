// answer-key.ts: reads `answer-key.json`, the graded answer for a review of the
// sample repository, so the tests and the comparison read one typed shape.
//
// The key is re-derived from Imran Saif's EXPECTED.md, never copied: his line
// numbers are ten ahead of his own fixture, and the sample drops the fixture's
// first five lines of StatusCard.tsx. `answer-key.test.ts` holds every keyed
// text to its keyed line in the vendored sample.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { findingClasses, severities } from "./review.js";

const sha = z.string().regex(/^[0-9a-f]{40}$/);
const cls = z.enum(findingClasses);

export const answerKeySchema = z
  .object({
    about: z.string(),
    source: z.object({ repo: z.url(), commit: sha, key: z.string() }).strict(),
    sample: z.object({ repo: z.url(), commit: sha, vendored: z.string() }).strict(),
    tokensFile: z.string(),
    findings: z.array(
      z
        .object({
          id: z.string().regex(/^F\d+$/),
          class: cls,
          severity: z.enum(severities),
          file: z.string(),
          line: z.int().positive(),
          endLine: z.int().positive().optional(),
          text: z.string().min(1),
          token: z.string().regex(/^--[a-z0-9-]+$/).nullable(),
          decide: z.literal(true).optional(),
          why: z.string(),
        })
        .strict(),
    ),
    decoys: z.array(
      z
        .object({
          id: z.string().regex(/^D\d+$/),
          file: z.string(),
          line: z.int().positive().nullable(),
          text: z.string().min(1).nullable(),
          allowedClasses: z.array(cls),
          why: z.string(),
        })
        .strict(),
    ),
    judgmentChecks: z.array(
      z.discriminatedUnion("check", [
        z
          .object({
            id: z.string(),
            check: z.literal("absorbed"),
            file: z.string(),
            lines: z.array(z.int().positive()),
            texts: z.array(z.string().min(1)),
            why: z.string(),
          })
          .strict(),
        z
          .object({
            id: z.string(),
            check: z.literal("gap-not-bypass"),
            file: z.string(),
            lines: z.array(z.int().positive()),
            texts: z.array(z.string().min(1)),
            allowedClasses: z.array(cls),
            why: z.string(),
          })
          .strict(),
        z
          .object({
            id: z.string(),
            check: z.literal("severity-not-flat"),
            expected: z.record(z.string().regex(/^F\d+$/), z.enum(severities)),
            why: z.string(),
          })
          .strict(),
        z
          .object({
            id: z.string(),
            check: z.literal("handed-back"),
            findings: z.array(z.string().regex(/^F\d+$/)),
            why: z.string(),
          })
          .strict(),
      ]),
    ),
  })
  .strict();

export type AnswerKey = z.infer<typeof answerKeySchema>;

/** The answer key beside this file, parsed. */
export function loadAnswerKey(): AnswerKey {
  const path = fileURLToPath(new URL("./answer-key.json", import.meta.url));
  return answerKeySchema.parse(JSON.parse(readFileSync(path, "utf8")));
}
