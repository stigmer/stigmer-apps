// review.ts: the one definition of the review an agent hands back.
//
// The agent hands it back as its turn's structured output: each review turn
// sends `reviewWireSchema()` as the run's `structuredOutputSchema`, so the
// platform holds the answer to the schema's shape, and the server then checks
// it with `reviewSchema`, whose rules (lengths, patterns, which fields go with
// which action, unique ids) the wire schema cannot carry. The proof script
// validates it the same way, the page shows it (each finding's edits left and
// right), and the comparison grades it against `answer-key.json`.
//
// Edits are exact-text replacements, the shape Claude Code's own Edit tool
// takes, not unified diffs: a model writes exact old and new text reliably, an
// edit is checked by finding its old text once in the file, and a left/right
// view is built from the pair. A finding whose fix is the person's call
// (an off-scale value no token fits) carries options and no edits, as
// design-enforce says: "do not invent a token ... hand the choice back".

import { z } from "zod";

export const findingClasses = [
  "detached-value",
  "off-scale",
  "bypassed-syntax",
  "reinvented-component",
  "gap",
  "decision-violated",
] as const;

export const severities = ["critical", "major", "minor"] as const;

const relativePath = z
  .string()
  .min(1)
  .refine((p) => !p.startsWith("/") && !p.split("/").includes(".."), {
    message: "a path relative to the repository's root",
  })
  .describe("a path relative to the repository's root, such as src/components/Card.tsx");

export const editSchema = z
  .object({
    file: relativePath,
    oldText: z.string().min(1).describe("text that occurs exactly once in the file as it is now"),
    newText: z.string().describe("what replaces it"),
  })
  .strict();

export const findingSchema = z
  .object({
    id: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{0,62}$/)
      .describe("short, stable, lowercase with dashes, unique in the review, such as card-shadow"),
    class: z.enum(findingClasses),
    severity: z.enum(severities),
    file: relativePath,
    startLine: z.int().positive(),
    endLine: z.int().positive(),
    why: z.string().min(1).describe("one or two plain sentences: what was written, and what the system already holds"),
    action: z.enum(["apply", "decide"]).describe("apply: the edits fix it; decide: the person chooses among options"),
    edits: z.array(editSchema).min(1).optional(),
    options: z.array(z.string().min(1)).min(2).optional(),
  })
  .strict()
  .superRefine((f, ctx) => {
    if (f.endLine < f.startLine) ctx.addIssue({ code: "custom", message: "endLine is before startLine", path: ["endLine"] });
    if (f.action === "apply" && (f.edits === undefined || f.options !== undefined)) {
      ctx.addIssue({ code: "custom", message: "an apply finding carries edits and no options", path: ["action"] });
    }
    if (f.action === "decide" && (f.options === undefined || f.edits !== undefined)) {
      ctx.addIssue({ code: "custom", message: "a decide finding carries options and no edits", path: ["action"] });
    }
  });

export const reviewSchema = z
  .object({
    repo: z.string().min(1).describe("the repository's address, as the message gave it"),
    commit: z
      .string()
      .regex(/^[0-9a-f]{7,40}$/)
      .nullable()
      .describe("the commit reviewed, or null when the workspace does not say"),
    audit: z
      .object({
        tool: z.string().min(1).describe("the check's command line as run"),
        summary: z.string().min(1).describe("what the check reported, in one or two sentences"),
        errors: z.int().nonnegative().describe("the check's error count"),
      })
      .strict(),
    findings: z.array(findingSchema),
    skipped: z
      .array(z.object({ what: z.string().min(1), why: z.string().min(1) }).strict())
      .describe("what was looked at and left alone, and why: decoys, unverifiable appearance claims"),
  })
  .strict()
  .superRefine((r, ctx) => {
    const seen = new Set<string>();
    r.findings.forEach((f, i) => {
      if (seen.has(f.id)) ctx.addIssue({ code: "custom", message: `finding id ${f.id} is used twice`, path: ["findings", i, "id"] });
      seen.add(f.id);
    });
  });

export type Review = z.infer<typeof reviewSchema>;
export type Finding = z.infer<typeof findingSchema>;
export type Edit = z.infer<typeof editSchema>;

/** The JSON Schema `reviewSchema` makes, every keyword included. */
export function reviewJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(reviewSchema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
}

/**
 * The keywords a structured-output schema may carry. Claude's structured
 * output takes no numerical constraints, no string constraints and no array
 * constraint but `minItems` of 0 or 1, and needs `additionalProperties: false`
 * on every object; the wire schema keeps only what both harnesses take.
 */
export const WIRE_KEYWORDS: ReadonlySet<string> = new Set([
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "enum",
  "anyOf",
  "description",
  "minItems",
]);

function toWire(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toWire);
  if (node === null || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === "properties") {
      out[key] = Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([name, schema]) => [name, toWire(schema)]));
    } else if (!WIRE_KEYWORDS.has(key) || (key === "minItems" && typeof value === "number" && value > 1)) {
      continue;
    } else {
      out[key] = toWire(value);
    }
  }
  return out;
}

/**
 * The schema each review turn sends as its `structuredOutputSchema`:
 * `reviewJsonSchema()` with the keywords structured output does not take
 * removed (`WIRE_KEYWORDS`). Nothing it drops goes unchecked: the returned
 * output is parsed with `reviewSchema`.
 */
export function reviewWireSchema(): Record<string, unknown> {
  return toWire(reviewJsonSchema()) as Record<string, unknown>;
}
