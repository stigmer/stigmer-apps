// review-contract.test.ts: the review contract takes a well-formed review and
// refuses the shapes the page and the grader could not use, and the schema a
// review turn sends holds only what structured output takes.

import { describe, expect, it } from "vitest";
import { reviewJsonSchema, reviewSchema, reviewWireSchema, WIRE_KEYWORDS } from "../contract/review.js";

function goodReview() {
  return {
    repo: "https://github.com/example/app",
    commit: "d55d05cd8a637affe7670aba552a1177cab03736",
    audit: { tool: "dwic-audit --json --no-baseline --no-telemetry", summary: "Color clean, Spacing clean.", errors: 0 },
    findings: [
      {
        id: "raw-text-colour",
        class: "detached-value",
        severity: "major",
        file: "src/Card.tsx",
        startLine: 9,
        endLine: 9,
        why: "#101828 is written raw; --color-text holds it.",
        action: "apply",
        edits: [{ file: "src/Card.tsx", oldText: 'color: "#101828"', newText: 'color: "var(--color-text)"' }],
      },
      {
        id: "card-padding",
        class: "off-scale",
        severity: "minor",
        file: "src/Card.tsx",
        startLine: 6,
        endLine: 6,
        why: "13px 21px is off the 4px scale and no token fits.",
        action: "decide",
        options: ["12px 20px (--space-3, a new 20px step)", "16px 24px (--space-4 --space-6)"],
      },
    ],
    skipped: [{ what: "zIndex: 10", why: "not a design-token value" }],
  };
}

type Mutable = ReturnType<typeof goodReview> & Record<string, unknown>;

function refuses(change: (r: Mutable) => void): string {
  const review = goodReview() as Mutable;
  change(review);
  const result = reviewSchema.safeParse(review);
  expect(result.success).toBe(false);
  return result.success ? "" : result.error.issues.map((i) => i.message).join("; ");
}

describe("reviewSchema", () => {
  it("takes a well-formed review", () => {
    expect(reviewSchema.parse(goodReview())).toEqual(goodReview());
  });

  it("takes a null commit and an empty review", () => {
    expect(reviewSchema.safeParse({ ...goodReview(), commit: null, findings: [], skipped: [] }).success).toBe(true);
  });

  it("refuses an apply finding without edits", () => {
    expect(refuses((r) => delete (r.findings[0] as Record<string, unknown>).edits)).toMatch(/carries edits/);
  });

  it("refuses an apply finding with options", () => {
    expect(refuses((r) => ((r.findings[0] as Record<string, unknown>).options = ["a", "b"]))).toMatch(/no options/);
  });

  it("refuses a decide finding with edits", () => {
    expect(refuses((r) => ((r.findings[1] as Record<string, unknown>).edits = [{ file: "a", oldText: "x", newText: "y" }]))).toMatch(
      /no edits/,
    );
  });

  it("refuses a decide finding with one option", () => {
    refuses((r) => ((r.findings[1] as Record<string, unknown>).options = ["only one"]));
  });

  it("refuses an id used twice", () => {
    expect(refuses((r) => (r.findings[1]!.id = r.findings[0]!.id))).toMatch(/used twice/);
  });

  it("refuses lines that run backwards", () => {
    expect(refuses((r) => (r.findings[0]!.endLine = 3))).toMatch(/before startLine/);
  });

  it.each(["/etc/passwd", "../outside.ts", "src/../../x.ts"])("refuses the path %j", (path) => {
    refuses((r) => (r.findings[0]!.file = path));
  });

  it("refuses an empty oldText", () => {
    refuses((r) => (r.findings[0]!.edits![0]!.oldText = ""));
  });

  it("refuses a class outside the six", () => {
    refuses((r) => ((r.findings[0] as Record<string, unknown>).class = "looks-off"));
  });

  it("refuses a key the contract does not define", () => {
    refuses((r) => (r.extra = true));
  });

  it("refuses a commit that is not a hash", () => {
    refuses((r) => (r.commit = "main"));
  });
});

describe("reviewJsonSchema", () => {
  it("is the JSON Schema of the contract, with every top-level key required", () => {
    const schema = reviewJsonSchema() as { type: string; required: string[]; additionalProperties: boolean };
    expect(schema.type).toBe("object");
    expect([...schema.required].sort()).toEqual(["audit", "commit", "findings", "repo", "skipped"]);
    expect(schema.additionalProperties).toBe(false);
  });
});

/** Every schema node under a JSON Schema: the root, each property's, each item's, each alternative. */
function nodes(schema: Record<string, unknown>): Record<string, unknown>[] {
  const found = [schema];
  const properties = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;
  for (const child of Object.values(properties)) found.push(...nodes(child));
  if (schema.items !== undefined) found.push(...nodes(schema.items as Record<string, unknown>));
  for (const alternative of (schema.anyOf ?? []) as Record<string, unknown>[]) found.push(...nodes(alternative));
  return found;
}

describe("reviewWireSchema", () => {
  const wire = reviewWireSchema();

  it("carries only the keywords structured output takes, and minItems of at most 1", () => {
    for (const node of nodes(wire)) {
      for (const key of Object.keys(node)) expect(WIRE_KEYWORDS.has(key), `keyword ${key}`).toBe(true);
      if (node.minItems !== undefined) expect(node.minItems).toBeLessThanOrEqual(1);
    }
  });

  it("closes every object, as structured output requires", () => {
    const objects = nodes(wire).filter((n) => n.type === "object");
    expect(objects.length).toBe(5);
    for (const node of objects) expect(node.additionalProperties).toBe(false);
  });

  it("drops what the full schema checks: patterns, lengths, bounds, the dialect", () => {
    const full = JSON.stringify(reviewJsonSchema());
    for (const dropped of ["pattern", "minLength", "maximum", "exclusiveMinimum", "$schema"]) {
      expect(full).toContain(`"${dropped}"`);
      expect(JSON.stringify(wire)).not.toContain(`"${dropped}"`);
    }
  });

  it("keeps the shape: the same properties, required fields, enums and descriptions", () => {
    const strip = (n: Record<string, unknown>) => ({ type: n.type, required: n.required, enum: n.enum, description: n.description });
    expect(nodes(wire).map(strip)).toEqual(nodes(reviewJsonSchema()).map(strip));
  });

  it("still takes a well-formed review's shape: a finding's property names are the contract's", () => {
    const finding = ((wire.properties as Record<string, Record<string, unknown>>).findings!.items as Record<string, unknown>).properties;
    expect(Object.keys(finding as object)).toEqual(["id", "class", "severity", "file", "startLine", "endLine", "why", "action", "edits", "options"]);
  });
});
