// skill.test.ts: the plugin's design-enforce skill is Imran Saif's command text,
// byte for byte, under our frontmatter. A hand edit to the body fails here; a
// new upstream version is a new pin, with a new hash and commit recorded below.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// imsaif/design-with-claude plugin/commands/design-enforce.md at this commit:
// the text after its frontmatter's closing line.
const UPSTREAM_COMMIT = "56cc6475c63a6ed436ae2c40e8c15fa90c268700";
const UPSTREAM_BODY_SHA256 = "c01b1605d8c2af3b1e206e2a68c3350966761210209099e903d3b5b8da063069";
const UPSTREAM_DESCRIPTION =
  "Use when code has drifted off the design system. Raw hex values and pixel numbers written where a token already exists, one-off components, library defaults left untouched. Finds every bypass and fixes it.";

const text = readFileSync(new URL("../plugin/skills/design-enforce/SKILL.md", import.meta.url), "utf8");
const closing = text.indexOf("\n---\n", 4);
const frontmatter = parse(text.slice(4, closing)) as Record<string, unknown>;
const body = text.slice(closing + "\n---\n".length);

describe(`the design-enforce skill (upstream ${UPSTREAM_COMMIT.slice(0, 10)})`, () => {
  it("opens with frontmatter naming the skill and carrying his description", () => {
    expect(text.startsWith("---\n")).toBe(true);
    expect(frontmatter).toEqual({ name: "design-enforce", description: UPSTREAM_DESCRIPTION });
  });

  it("carries his command's body byte for byte", () => {
    expect(createHash("sha256").update(body, "utf8").digest("hex")).toBe(UPSTREAM_BODY_SHA256);
  });
});
