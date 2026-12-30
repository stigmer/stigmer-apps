// report.ts: the short report the designer downloads beside the patch: the
// repository and commit, what the token check said, each finding with what
// became of it on the page, and what the agent looked at and left alone.
//
// A finding is applied, not applied, conflicted (an earlier finding took its
// text away), or unmatched (its edit is not in the code); a decision is the
// option the designer picked, or not decided. Nothing here asks the agent
// again: a decision is recorded, not acted on.

import type { Finding } from "../contract/review.js";
import { applyFindings, applyOrder } from "./apply.js";
import type { AnchoredReview, Choices } from "./model.js";
import { PATCH_FILE } from "./patch.js";

/** The report's file name when it is downloaded. */
export const REPORT_FILE = "review.md";

export type FindingState =
  | { readonly kind: "applied" }
  | { readonly kind: "not-applied" }
  | { readonly kind: "conflicted"; readonly why: string }
  | { readonly kind: "unmatched"; readonly why: string }
  | { readonly kind: "decided"; readonly option: string }
  | { readonly kind: "undecided" };

/** What became of each finding under the designer's choices, by id. */
export function findingStates(anchored: AnchoredReview, choices: Choices): Record<string, FindingState> {
  const { review, sources, anchors } = anchored;
  const result = applyFindings(sources, review.findings, new Set(choices.applied));
  const applied = new Set(result.applied);
  const refused = new Map(result.notApplied.map((n) => [n.id, n.why]));
  const states: Record<string, FindingState> = {};
  for (const f of review.findings) {
    const anchor = anchors[f.id];
    if (f.action === "decide") {
      const option = choices.decisions[f.id];
      states[f.id] = option === undefined ? { kind: "undecided" } : { kind: "decided", option };
    } else if (anchor !== undefined && !anchor.ok) {
      states[f.id] = { kind: "unmatched", why: anchor.problem };
    } else if (applied.has(f.id)) {
      states[f.id] = { kind: "applied" };
    } else if (refused.has(f.id)) {
      states[f.id] = { kind: "conflicted", why: refused.get(f.id) ?? "" };
    } else {
      states[f.id] = { kind: "not-applied" };
    }
  }
  return states;
}

/** A state in the report's words. */
export function stateWords(state: FindingState): string {
  switch (state.kind) {
    case "applied":
      return "Applied";
    case "not-applied":
      return "Not applied";
    case "conflicted":
      return `Not applied: ${state.why}`;
    case "unmatched":
      return `Cannot be applied: ${state.why}`;
    case "decided":
      return `Your decision: ${state.option}`;
    case "undecided":
      return "Your decision: not decided";
  }
}

/** A finding's lines as the report cites them: file:12 or file:12-14. */
export function placeOf(f: Pick<Finding, "file" | "startLine" | "endLine">): string {
  return f.endLine === f.startLine ? `${f.file}:${f.startLine}` : `${f.file}:${f.startLine}-${f.endLine}`;
}

/** The report's Markdown. */
export function reportFor(anchored: AnchoredReview, choices: Choices): string {
  const { repo, review } = anchored;
  const states = findingStates(anchored, choices);
  const count = (kind: FindingState["kind"]) => Object.values(states).filter((s) => s.kind === kind).length;
  const lines: string[] = [
    `# Design review of ${repo.owner}/${repo.name}`,
    "",
    `- Repository: ${repo.url}`,
    `- Commit: ${repo.commit}`,
    `- Token check: \`${review.audit.tool}\`: ${review.audit.summary} (${review.audit.errors} errors)`,
    `- Findings: ${review.findings.length}; applied ${count("applied")}, decided ${count("decided")}, not decided ${count("undecided")}`,
    count("applied") > 0 ? `- The applied findings are in ${PATCH_FILE}: \`git apply ${PATCH_FILE}\` at that commit.` : "- Nothing was applied.",
    "",
    "## Findings",
  ];
  for (const f of applyOrder(review.findings)) {
    const state = states[f.id] ?? { kind: "not-applied" };
    lines.push("", `### ${f.severity}: ${f.class} at ${placeOf(f)} (\`${f.id}\`)`, "", f.why, "", `**${stateWords(state)}**`);
    if (f.action === "decide" && f.options !== undefined) {
      lines.push("", "The options the agent offered:", "", ...f.options.map((o) => `- ${o}${state.kind === "decided" && state.option === o ? " (picked)" : ""}`));
    }
  }
  if (review.skipped.length > 0) {
    lines.push("", "## Looked at and left alone", "", ...review.skipped.map((s) => `- ${s.what}: ${s.why}`));
  }
  return lines.join("\n") + "\n";
}
