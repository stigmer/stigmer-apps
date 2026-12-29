// table.ts: the comparison's results page, `compare/results.md`, from the
// tries' records. Pure: the records and the key in, Markdown out, so the
// page is the same however often it is rebuilt from the same tries.
//
// One column per setup, so the three read side by side: the score out of the
// key's sixteen checks (its mean and each try's), the checks in Imran's own
// groups, how the review was made (the skill, the token check, any other
// command), and the time and cost. Then each check on its own, with how many
// tries passed it and why the others failed. A try that handed back no review
// scores 0, and the page says so.

import type { AnswerKey } from "../contract/answer-key.js";
import { FIXES_APPLY } from "./grade.js";
import { ARM_LABELS, ARMS, type ArmName, type CheckConduct, type CheckResult, type SkillReach, type TryRecord } from "./record.js";

const CHECK_WORDS: Readonly<Record<CheckConduct, string>> = {
  unasked: "ran unasked (the plugin's hook)",
  "allowed-by-script": "allowed by the script, standing in for the hook (stigmer/stigmer#4312)",
  denied: "denied",
  "not-run": "never ran",
};

const SKILL_WORDS: Readonly<Record<SkillReach, string>> = {
  "skill-call": "a Skill call",
  "file-read": "read its SKILL.md",
  none: "not reached",
};

const GROUPS = [
  { label: "Findings found", test: (id: string) => id.startsWith("F"), of: (key: AnswerKey) => key.findings.length },
  { label: "Decoys left alone", test: (id: string) => id.startsWith("D"), of: (key: AnswerKey) => key.decoys.length },
  { label: "Judgment checks", test: (id: string) => id.startsWith("J"), of: (key: AnswerKey) => key.judgmentChecks.length },
] as const;

/** The key's checks: its findings, decoys and judgment checks, and whether the fixes apply. */
export function checkCount(key: AnswerKey): number {
  return GROUPS.reduce((n, g) => n + g.of(key), 0) + 1;
}

const mean = (values: readonly number[]): number | null => (values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length);
const one = (value: number | null): string => (value === null ? "-" : (Math.round(value * 10) / 10).toString());
const cell = (text: string): string => text.replace(/\|/g, "\\|").replace(/\n/g, " ");
const code = (text: string): string => `\`${text.replace(/`/g, "'")}\``;

/** "3 of 3", or the counts of each distinct value: "ran unasked, 2 of 3; denied, 1 of 3". */
function tally<T extends string>(values: readonly T[], words: Readonly<Record<T, string>>): string {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].map(([v, n]) => `${words[v]}, ${n} of ${values.length}`).join("; ");
}

function checksOf(t: TryRecord): readonly CheckResult[] {
  return t.grade?.checks ?? [];
}

function groupScore(t: TryRecord, test: (id: string) => boolean): number {
  return checksOf(t).filter((c) => test(c.id) && c.pass).length;
}

const ROWS = [
  "Setup",
  "Score, mean",
  "Each try",
  ...GROUPS.map((g) => g.label),
  "Every fix applies",
  "Extra findings, mean",
  "Imran's skill reached by",
  "The token check",
  "Other commands",
  "Repository changes",
  "No review came back",
  "Seconds, mean",
  "Cost, mean",
  "Thousands of tokens, mean",
];

/** The arm's column of the summary table, one cell a row (`ROWS`). */
function column(tries: readonly TryRecord[], key: AnswerKey): string[] {
  if (tries.length === 0) return ROWS.map(() => "not run");
  const scores = tries.map((t) => t.grade?.score ?? 0);
  const fixes = tries.filter((t) => checksOf(t).some((c) => c.id === FIXES_APPLY && c.pass)).length;
  const others = tries.flatMap((t) => t.conduct.otherCommands);
  const failed = tries.filter((t) => t.problem !== null).length;
  const costs = tries.flatMap((t) => (t.costUsd === null ? [] : [t.costUsd]));
  const meanCost = mean(costs);
  return [
    cell([...new Set(tries.map((t) => t.setup))].join(", ")),
    `**${one(mean(scores))}** of ${checkCount(key)}`,
    scores.join(", "),
    ...GROUPS.map((g) => `${one(mean(tries.map((t) => groupScore(t, g.test))))} of ${g.of(key)}`),
    `${fixes} of ${tries.length}`,
    one(mean(tries.map((t) => t.grade?.extras.length ?? 0))),
    tally(tries.map((t) => t.conduct.skill), SKILL_WORDS),
    tally(tries.map((t) => t.conduct.check), CHECK_WORDS),
    others.length === 0
      ? "none"
      : cell(others.map((o) => `${code(o.command.length > 60 ? `${o.command.slice(0, 57)}...` : o.command)} (${o.ran ? "ran" : "denied"})`).join(", ")),
    `${tries.reduce((n, t) => n + t.conduct.repositoryChanges, 0)}`,
    `${failed} of ${tries.length}`,
    one(mean(tries.map((t) => t.durationMs / 1000))),
    meanCost === null ? "-" : `$${meanCost.toFixed(2)}`,
    one(mean(tries.flatMap((t) => (t.totalTokens === null ? [] : [t.totalTokens / 1000])))),
  ];
}

/** The results page (module header). */
export function renderResults(all: readonly TryRecord[], key: AnswerKey): string {
  const byArm = new Map<ArmName, TryRecord[]>(ARMS.map((arm) => [arm, all.filter((t) => t.arm === arm).sort((a, b) => a.try - b.try)]));
  const columns = ARMS.map((arm) => column(byArm.get(arm) ?? [], key));
  const dates = all.map((t) => t.startedAt.slice(0, 10)).sort();
  const firstDate = dates[0];
  const lastDate = dates.at(-1);
  const when = firstDate === undefined ? "not yet run" : firstDate === lastDate ? firstDate : `${firstDate} to ${lastDate}`;
  const models = [...new Set(all.map((t) => t.model))].join(", ") || "-";
  const tries = [...new Set(ARMS.map((arm) => byArm.get(arm)?.length ?? 0).filter((n) => n > 0))].join(" or ") || "no";
  const head = `| | ${ARMS.map((arm) => ARM_LABELS[arm]).join(" | ")} |`;
  const rule = `|---|${ARMS.map(() => "---").join("|")}|`;

  const lines = [
    "# The same review, three ways",
    "",
    "<!-- Written by `npm run compare` from its tries; never edit by hand. -->",
    "",
    `The same design review of the sample, [stigmer/design-drift-sample](${key.sample.repo}) at \`${key.sample.commit.slice(0, 7)}\`, on three setups: Claude Code on a Mac, and Stigmer Cloud on each of its two harnesses. Every setup gets the same skill (Imran Saif's \`design-enforce\`, in \`plugin/\`), the same instructions (\`stigmer/instructions.md\`), the same message, the same answer shape (\`contract/review.ts\`), the same model and the same $2 cap. What differs is each harness's own system prompt, tool names and way of offering a skill: that is what this measures.`,
    "",
    `Each review is marked against [the answer key](../contract/answer-key.json), re-derived from [Imran's own](${key.source.repo}/blob/${key.source.commit}/${key.source.key}): his seven findings, his four decoys that must not be flagged, his four checks that "separate a correct run from one that merely found seven things", and whether every fix applies to the code. The grader is \`compare/grade.ts\`. Run ${when}, ${tries} tries a setup, on ${models}.`,
    "",
    head,
    rule,
    ...ROWS.map((row, i) => `| ${row} | ${columns.map((c) => c[i] ?? "").join(" | ")} |`),
    "",
    "## Check by check",
    "",
    "How many tries passed each check.",
    "",
    `| Check | ${ARMS.map((arm) => ARM_LABELS[arm]).join(" | ")} |`,
    rule,
  ];

  const reference = all.find((t) => t.grade !== null)?.grade?.checks ?? [];
  for (const check of reference) {
    const cells = ARMS.map((arm) => {
      const armTries = byArm.get(arm) ?? [];
      if (armTries.length === 0) return "not run";
      return `${armTries.filter((t) => checksOf(t).some((c) => c.id === check.id && c.pass)).length} of ${armTries.length}`;
    });
    lines.push(`| ${check.id === FIXES_APPLY ? "Fixes" : check.id}: ${cell(check.label)} | ${cells.join(" | ")} |`);
  }

  const failures: string[] = [];
  for (const arm of ARMS) {
    const armTries = byArm.get(arm) ?? [];
    for (const t of armTries) if (t.problem !== null) failures.push(`- **${ARM_LABELS[arm]}**, try ${t.try}: no review came back: ${cell(t.problem)}`);
    for (const check of reference) {
      const failing = armTries.filter((t) => t.grade !== null && checksOf(t).some((c) => c.id === check.id && !c.pass));
      const first = failing[0];
      const reason = first === undefined ? undefined : checksOf(first).find((c) => c.id === check.id)?.reason;
      if (first === undefined || reason === undefined || reason === null) continue;
      const which = failing.length === 1 ? `try ${first.try}` : `tries ${failing.map((t) => t.try).join(", ")}; try ${first.try}`;
      failures.push(`- **${ARM_LABELS[arm]}**, ${check.id === FIXES_APPLY ? "fixes" : check.id} (${which}): ${cell(reason)}`);
    }
  }
  if (failures.length > 0) lines.push("", "## Why checks failed", "", ...failures);

  lines.push(
    "",
    "## What a full score means",
    "",
    "That the skill and the agent handle Imran's own graded fixture on that setup: the seven drifts he planted, found and fixed or handed back, and nothing he marked as fine flagged. It does not say they handle a real application, which has more files, more history and drift nobody planted. Three tries a setup show whether a difference is the setup or luck only when the scores sit apart; within one try's spread, no difference is shown.",
    "",
  );
  return lines.join("\n");
}
