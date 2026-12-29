// report.test.ts: the downloaded report says what became of every finding:
// applied, not applied, conflicted, unmatched, or the designer's decision,
// and lists what the agent left alone.

import { describe, expect, it } from "vitest";
import { findingStates, placeOf, reportFor, stateWords } from "../review/report.js";
import { CARD, sampleAnchored } from "./sample-review.js";

describe("findingStates", () => {
  it("names every state from the designer's choices", () => {
    const states = findingStates(sampleAnchored(), {
      applied: ["dismiss-button", "button-background", "warning-colour"],
      decisions: { "card-padding": "16px 24px: --space-4 and --space-6" },
    });
    expect(states).toEqual({
      "button-background": { kind: "conflicted", why: `it conflicts with a finding applied before it: its edit's old text is not in ${CARD}` },
      "warning-colour": { kind: "applied" },
      "success-colour": { kind: "not-applied" },
      "text-colour": { kind: "not-applied" },
      "card-padding": { kind: "decided", option: "16px 24px: --space-4 and --space-6" },
      "dismiss-button": { kind: "applied" },
      "card-radius": { kind: "unmatched", why: `its edit's old text is not in ${CARD}` },
    });
  });

  it("says not decided for a decision with no pick", () => {
    expect(findingStates(sampleAnchored(), { applied: [], decisions: {} })["card-padding"]).toEqual({ kind: "undecided" });
    expect(stateWords({ kind: "undecided" })).toBe("Your decision: not decided");
  });
});

describe("reportFor", () => {
  const anchored = sampleAnchored();
  const report = reportFor(anchored, { applied: ["warning-colour"], decisions: { "card-padding": "12px 20px: --space-3 and a new 20px step" } });

  it("heads with the repository, the commit, the check and the counts", () => {
    expect(report).toContain("# Design review of stigmer/design-drift-sample\n");
    expect(report).toContain(`- Commit: ${anchored.repo.commit}\n`);
    expect(report).toContain("- Token check: `dwic-audit --json --no-baseline --no-telemetry`: Every check is clean. (0 errors)\n");
    expect(report).toContain("- Findings: 7; applied 1, decided 1, not decided 0\n");
    expect(report).toContain("`git apply changes.patch`");
  });

  it("lists findings most severe first, each with its state, and marks the picked option", () => {
    const headings = report.split("\n").filter((l) => l.startsWith("### "));
    expect(headings[0]).toBe(`### critical: detached-value at ${CARD}:14 (\`warning-colour\`)`);
    expect(headings).toHaveLength(7);
    expect(report).toContain("**Applied**");
    expect(report).toContain("**Your decision: 12px 20px: --space-3 and a new 20px step**");
    expect(report).toContain("- 12px 20px: --space-3 and a new 20px step (picked)\n- 16px 24px: --space-4 and --space-6\n");
  });

  it("lists what was left alone, and says when nothing was applied", () => {
    expect(report).toContain("## Looked at and left alone\n\n- zIndex: 10: not a design-token value\n");
    expect(reportFor(anchored, { applied: [], decisions: {} })).toContain("- Nothing was applied.\n");
  });

  it("cites a range of lines as a range", () => {
    expect(placeOf({ file: "a.tsx", startLine: 18, endLine: 27 })).toBe("a.tsx:18-27");
  });
});
