// anchor.ts: a finished review becomes what the page shows: the review, the
// files it cites at the reviewed commit, and whether each finding's edits
// match those files (`review/apply.ts`, `anchorsOf`). The agent's edits are
// checked against GitHub's copy of the commit the conversation cloned, never
// against anything the agent wrote, so a finding the page applies is one whose
// old text is really there, once.

import type { Review } from "../contract/review.js";
import { anchorsOf } from "../review/apply.js";
import type { AnchoredReview, ReviewedRepo } from "../review/model.js";
import { MAX_FILES } from "./github.js";

/** The files a review cites: each finding's file and each edit's, in first-cited order. */
export function citedFiles(review: Review): string[] {
  const files = new Set<string>();
  for (const f of review.findings) {
    files.add(f.file);
    for (const edit of f.edits ?? []) files.add(edit.file);
  }
  return [...files];
}

/** The review with its sources and anchors; a cited file GitHub does not have is left out, and its edits do not anchor. */
export async function anchorReview(
  readFile: (repo: ReviewedRepo, path: string) => Promise<string | undefined>,
  repo: ReviewedRepo,
  review: Review,
): Promise<AnchoredReview> {
  const files = citedFiles(review);
  if (files.length > MAX_FILES) throw new Error(`the review cites ${files.length} files; the page reads at most ${MAX_FILES}`);
  const read = await Promise.all(files.map(async (path) => [path, await readFile(repo, path)] as const));
  const sources: Record<string, string> = {};
  for (const [path, text] of read) if (text !== undefined) sources[path] = text;
  return { repo, review, sources, anchors: anchorsOf(sources, review) };
}
