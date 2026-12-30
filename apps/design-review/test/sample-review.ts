// sample-review.ts: a review of the vendored sample, as an agent could hand it
// back, whose edits match the sample's real files, and the sources it cites.
// The tests of the page's logic, the server and the patch share it. Not a
// test itself (vitest runs only *.test.ts).
//
// It holds each case the page must handle: two status colours and a text
// colour to apply, an off-scale padding to decide, a rebuilt button whose two
// edits Apply all must leave, a less severe raw background inside that button
// (it conflicts once the button is replaced), and one edit that is not in the
// code.

import { readFileSync } from "node:fs";
import { loadAnswerKey } from "../contract/answer-key.js";
import { reviewSchema, type Review } from "../contract/review.js";
import { anchorsOf, type Sources } from "../review/apply.js";
import type { AnchoredReview } from "../review/model.js";

export const CARD = "src/components/StatusCard.tsx";
export const TOKENS = "src/styles/tokens.css";

const read = (path: string) => readFileSync(new URL(`../contract/sample/${path}`, import.meta.url), "utf8");

/** The cited files at the sample's commit, read from the vendored copy. */
export function sampleSources(): Sources {
  return { [CARD]: read(CARD), [TOKENS]: read(TOKENS) };
}

const BUTTON_BEFORE = `      <button
        style={{
          padding: "8px 16px",
          borderRadius: "8px",
          background: "#1f3b90",
          fontWeight: 700,
        }}
      >
        Dismiss
      </button>`;

export function sampleReview(): Review {
  const { sample } = loadAnswerKey();
  return reviewSchema.parse({
    repo: sample.repo,
    commit: sample.commit,
    audit: { tool: "dwic-audit --json --no-baseline --no-telemetry", summary: "Every check is clean.", errors: 0 },
    findings: [
      {
        id: "button-background",
        class: "detached-value",
        severity: "minor",
        file: CARD,
        startLine: 22,
        endLine: 22,
        why: "#1f3b90 is written raw; --color-primary holds it.",
        action: "apply",
        edits: [{ file: CARD, oldText: 'background: "#1f3b90",', newText: 'background: "var(--color-primary)",' }],
      },
      {
        id: "warning-colour",
        class: "detached-value",
        severity: "critical",
        file: CARD,
        startLine: 14,
        endLine: 14,
        why: "You wrote #f79009, but --color-warning holds it.",
        action: "apply",
        edits: [{ file: CARD, oldText: '? "#f79009"', newText: '? "var(--color-warning)"' }],
      },
      {
        id: "success-colour",
        class: "detached-value",
        severity: "critical",
        file: CARD,
        startLine: 14,
        endLine: 14,
        why: "You wrote #027a48, but --color-success holds it.",
        action: "apply",
        edits: [{ file: CARD, oldText: ': "#027a48"', newText: ': "var(--color-success)"' }],
      },
      {
        id: "text-colour",
        class: "detached-value",
        severity: "major",
        file: CARD,
        startLine: 9,
        endLine: 9,
        why: "#101828 is written raw; --color-text holds it.",
        action: "apply",
        edits: [{ file: CARD, oldText: 'color: "#101828"', newText: 'color: "var(--color-text)"' }],
      },
      {
        id: "card-padding",
        class: "off-scale",
        severity: "minor",
        file: CARD,
        startLine: 6,
        endLine: 6,
        why: "13px 21px is off the 4px scale and no token fits.",
        action: "decide",
        options: ["12px 20px: --space-3 and a new 20px step", "16px 24px: --space-4 and --space-6"],
      },
      {
        id: "dismiss-button",
        class: "reinvented-component",
        severity: "major",
        file: CARD,
        startLine: 18,
        endLine: 27,
        why: "A hand-made button with the library's own values; the library's Button already is it.",
        action: "apply",
        edits: [
          { file: CARD, oldText: "export function StatusCard", newText: 'import { Button } from "./Button";\n\nexport function StatusCard' },
          { file: CARD, oldText: BUTTON_BEFORE, newText: "      <Button>Dismiss</Button>" },
        ],
      },
      {
        id: "card-radius",
        class: "detached-value",
        severity: "minor",
        file: CARD,
        startLine: 7,
        endLine: 7,
        why: "5px is written raw.",
        action: "apply",
        edits: [{ file: CARD, oldText: 'borderRadius: "6px"', newText: 'borderRadius: "var(--radius-sm)"' }],
      },
    ],
    skipped: [{ what: "zIndex: 10", why: "not a design-token value" }],
  });
}

/** The sample review as the server hands it to the page. */
export function sampleAnchored(): AnchoredReview {
  const review = sampleReview();
  const sources = sampleSources();
  const { sample } = loadAnswerKey();
  return {
    repo: { url: sample.repo, owner: "stigmer", name: "design-drift-sample", commit: sample.commit },
    review,
    sources,
    anchors: anchorsOf(sources, review),
  };
}
