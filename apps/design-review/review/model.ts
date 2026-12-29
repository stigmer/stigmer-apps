// model.ts: what the server hands the page for one finished review, and what
// the designer has chosen on it. Shared by the server, the page and the tests.

import type { Review } from "../contract/review.js";
import type { Anchor, Sources } from "./apply.js";

/** The repository a review read, at the commit its conversation pinned. */
export interface ReviewedRepo {
  /** https://github.com/<owner>/<name> */
  readonly url: string;
  readonly owner: string;
  readonly name: string;
  /** The full commit hash the conversation cloned. */
  readonly commit: string;
}

/** A review, the files it cites at the reviewed commit, and whether each finding's edits match them. */
export interface AnchoredReview {
  readonly repo: ReviewedRepo;
  readonly review: Review;
  readonly sources: Sources;
  readonly anchors: Readonly<Record<string, Anchor>>;
}

/** What the designer has done on the page: the findings applied, and the option picked for each decision. */
export interface Choices {
  readonly applied: readonly string[];
  readonly decisions: Readonly<Record<string, string>>;
}

export const NO_CHOICES: Choices = { applied: [], decisions: {} };

export const HARNESSES = ["stigmer", "claude"] as const;
export type HarnessName = (typeof HARNESSES)[number];

/** What a review cost and how long it took, as the server recorded its run. */
export interface ReviewUsage {
  readonly model: string | null;
  readonly totalTokens: number | null;
  readonly estimatedCostUsd: number | null;
  readonly durationMs: number | null;
  /** The branches or pull requests the run wrote back; a review writes none. */
  readonly writeBacks: number;
}

// The events stream's frames (`server/api.ts`), as the page reads them.

/** A step of the agent's, in Stigmer's words; sent again whenever its words or state change. */
export interface StepFrame {
  readonly id: string;
  readonly text: string;
  readonly state: string;
}

/** A call that waits for a person's approval. */
export interface AskFrame {
  readonly toolUseId: string;
  readonly text: string;
  readonly message: string;
  readonly preview: string;
}

/** The last frame: the anchored review, or why there is none. */
export type ReviewFrame =
  | { readonly ok: true; readonly anchored: AnchoredReview; readonly usage: ReviewUsage | null; readonly runId: string }
  | { readonly ok: false; readonly problem: string; readonly usage: ReviewUsage | null; readonly runId: string };

/** What the page shows about a review's settings. */
export interface AppConfig {
  readonly sample: { readonly repo: string; readonly commit: string };
  readonly harnesses: readonly HarnessName[];
  readonly model: string;
  readonly maxCostUsd: number;
  readonly org: string;
  readonly consoleUrl: string | null;
}
