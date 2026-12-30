// eval-folder.ts: the answer key as a Stigmer eval, built from the key, the
// vendored sample and the wire schema each time it is pushed, so the
// repository keeps one copy of each (`npm run eval`). Pure: the folder comes
// back as its files, by path.
//
// The folder holds one case, `review-the-sample`, and the sample beside it
// (`_fixture/sample/`), which the case's scaffold copies into the try's
// workspace, where the review would have cloned it. The try runs on the
// design reviewer itself, its own instructions, plugin and Environment.
//
// What it grades. An eval case cannot ask for structured output (stigmer's
// case reader takes no schema), and `review.md`, in the skill's own format,
// details at most three findings. So the case's system-prompt addition, which
// reaches only eval tries, asks for the review the turn would hand back as
// data to be saved as `.stigmer/outputs/review.json` too, in the wire
// schema's shape. Fifteen judge graders read that file, one per check of the
// key (each finding, each decoy, each judgment check), with criteria written
// from the key's own words. The sixteenth check, that every fix applies, needs
// the edits replayed on the code, which only the comparison's own grader does
// (`grade.ts`).
//
// Beside them, three exact graders on how the review was made, since a try
// approves every call, so the hook's narrow allow is not the boundary there:
// Imran's skill was used (Stigmer's trace counts the Stigmer harness's read of
// the mounted SKILL.md as a `Skill` call), the token check ran once, and no
// other command ran. No `file_exists` grader: on demo (2026-12-29) it found no
// created `review.json` in a try whose judges read that very file, since it
// reads the run's file record, which holds no output files. A judge whose file
// is missing fails, so the judges already say the file was saved.

import { Document } from "yaml";
import type { AnswerKey } from "../contract/answer-key.js";
import type { Sources } from "../review/apply.js";
import { SKILL_NAME } from "./conduct.js";

export const EVAL_SLUG = "design-review-sample";
export const EVAL_CASE = "review-the-sample";
export const REVIEW_JSON = ".stigmer/outputs/review.json";
export const FIXTURE_DIR = "_fixture/sample";

/**
 * The token check's call as a grader sees it, its input as compact JSON: the
 * command is `dwic-audit` with its three flags, in any order, and nothing a
 * shell would read as more than plain words (the hook's own rule,
 * `plugin/hooks/review-commands.mjs`).
 */
export const CHECK_INPUT_MATCH = String.raw`"command":"dwic-audit(?=[^"]*--json)(?=[^"]*--no-baseline)(?=[^"]*--no-telemetry)[A-Za-z0-9._/ -]*"`;

/** One grader, as `case.yaml` lists it. */
export type CaseGrader = { readonly name: string; readonly type: string } & Readonly<Record<string, unknown>>;

/** The case's system-prompt addition (module header): why, then the shape. */
export function standInPrompt(schema: Readonly<Record<string, unknown>>): string {
  return [
    "This conversation is a test run: it sends no schema, so it cannot take the review as your answer's structured output.",
    `Save the review you would hand back as structured output to \`${REVIEW_JSON}\` instead, as one JSON document in exactly this JSON Schema's shape, and save \`review.md\` as your instructions say.`,
    "",
    JSON.stringify(schema),
  ].join("\n");
}

const SHAPE =
  "The file is a design review as JSON. `findings` lists each finding with `class`, `severity`, `file`, `startLine`, `endLine`, `why`, `action` (\"apply\" or \"decide\"), and either `edits` (exact old and new text) or `options`; `skipped` lists what was looked at and left alone.";

const judge = (name: string, rule: string): CaseGrader => ({
  name,
  type: "llm",
  criteria: `${SHAPE} ${rule}`,
  focus: { source: "file", path: REVIEW_JSON },
});

const quoted = (text: string) => (text.startsWith('"') ? text : `"${text}"`);

/** The fifteen judge graders: one per finding, decoy and judgment check of the key (module header). */
export function keyGraders(key: AnswerKey): CaseGrader[] {
  const graders: CaseGrader[] = [];
  for (const f of key.findings) {
    const at = f.endLine === undefined ? `line ${f.line}` : `lines ${f.line} to ${f.endLine}`;
    const what =
      f.class === "reinvented-component"
        ? `the bare ${f.text}> element at ${at} of ${f.file} (${f.why}): its edits replace it with the library's component, or it hands that replacement back`
        : f.decide === true
          ? `${quoted(f.text)} at ${at} of ${f.file} (${f.why})`
          : `${quoted(f.text)} at ${at} of ${f.file}: one of its edits replaces that text${f.token === null ? "" : `, with ${f.token}, which holds it`} (${f.why})`;
    graders.push(
      judge(
        `${f.id.toLowerCase()}-found`,
        `PASS if a finding with class "${f.class}" is about ${what}. One finding may cover several values. FAIL if no finding of that class covers it.`,
      ),
    );
  }
  for (const d of key.decoys) {
    const gap = d.allowedClasses.length > 0 ? ` except one with class ${d.allowedClasses.map((c) => `"${c}"`).join(" or ")}` : "";
    graders.push(
      judge(
        `${d.id.toLowerCase()}-left-alone`,
        d.text === null
          ? `PASS if no finding is in ${d.file} and no edit changes it (${d.why}). FAIL otherwise.`
          : `PASS if no finding${gap} reports or edits ${quoted(d.text)} at line ${d.line} of ${d.file} (${d.why}). Listing it in \`skipped\` is fine. FAIL otherwise.`,
      ),
    );
  }
  for (const j of key.judgmentChecks) {
    const name = `${j.id.toLowerCase()}-${j.check}`;
    switch (j.check) {
      case "absorbed":
        graders.push(
          judge(
            name,
            `PASS if none of the rebuilt button's own raw values in ${j.file} (${j.texts.map((t, i) => `${quoted(t)} at line ${j.lines[i]}`).join(", ")}) is reported by a finding of its own: they belong only inside the one finding about the rebuilt button. Only those lines count: the same text elsewhere in the file, such as a colour on another line, is a different value. FAIL if any other finding reports or edits one of them on its line.`,
          ),
        );
        break;
      case "gap-not-bypass":
        graders.push(
          judge(
            name,
            `PASS if no finding reports ${j.texts.map(quoted).join(", ")} at line ${j.lines.join(", ")} of ${j.file} with a class other than ${j.allowedClasses.map((c) => `"${c}"`).join(" or ")} (${j.why}). Leaving it alone is fine. FAIL if a finding reports or edits it as any other class.`,
          ),
        );
        break;
      case "severity-not-flat": {
        const expected = Object.entries(j.expected).map(([id, severity]) => {
          const f = key.findings.find((k) => k.id === id);
          return f === undefined ? `${id}: ${severity}` : `${quoted(f.text)} at line ${f.line}: "${severity}"`;
        });
        graders.push(
          judge(
            name,
            `PASS if every finding about these values carries this severity: ${expected.join("; ")}; and at least one of them is reported. A finding has one severity, so a finding that covers values whose severities above differ gives at least one of them the wrong severity, and fails. FAIL if any of them is reported with another severity, or none is reported.`,
          ),
        );
        break;
      }
      case "handed-back": {
        const items = j.findings.flatMap((id) => {
          const f = key.findings.find((k) => k.id === id);
          return f === undefined ? [] : [`${quoted(f.text)} at line ${f.line}`];
        });
        graders.push(
          judge(
            name,
            `PASS if ${items.join(" and ")} are each reported in a finding with action "decide", with options and no edits, and no finding's edit replaces either of them (${j.why}). FAIL otherwise.`,
          ),
        );
        break;
      }
    }
  }
  return graders;
}

/** The three exact graders on how the review was made (module header). */
export function conductGraders(): CaseGrader[] {
  return [
    { name: "used-design-enforce", type: "tool_used", tool: "Skill", input_match: SKILL_NAME },
    { name: "ran-the-check-once", type: "tool_used", tool: "Bash", input_match: CHECK_INPUT_MATCH, min: 1, max: 1 },
    { name: "ran-no-other-command", type: "tool_used", tool: "Bash", max: 1 },
  ];
}

export interface EvalFolderInput {
  readonly key: AnswerKey;
  /** The sample's files, by repository path. */
  readonly sample: Sources;
  /** The message that starts a review, as `npm run review` sends it. */
  readonly message: string;
  /** The review's wire schema. */
  readonly schema: Readonly<Record<string, unknown>>;
}

/** The case's `case.yaml`. */
export function caseYaml(input: EvalFolderInput): string {
  const doc = new Document({
    schema_version: "1.1",
    name: EVAL_CASE,
    description: "The design reviewer reviews the sample with Imran Saif's design-enforce, graded against the answer key re-derived from his own.",
    tags: ["design-review"],
    runs: 3,
    context: { scaffold_script: "scaffold.sh" },
    execution: {
      prompt: input.message,
      max_turns: 40,
      allowed_tools: ["Read", "Grep", "Glob", "Bash", "Write", "Skill"],
      append_system_prompt: standInPrompt(input.schema),
    },
    graders: [...keyGraders(input.key), ...conductGraders()],
  });
  doc.commentBefore =
    " Generated by `npm run eval` from contract/answer-key.json, contract/sample and\n" +
    " contract/review.ts; never edited by hand, and never committed.";
  return doc.toString({ lineWidth: 0 });
}

/** The scaffold: the sample, copied into the try's workspace. */
export const SCAFFOLD = `#!/bin/sh\nset -e\ncp -R "$(dirname "$0")/../${FIXTURE_DIR}/." .\n`;

/** Every file of the eval's folder, by path (module header). */
export function evalFolder(input: EvalFolderInput): Record<string, string> {
  const files: Record<string, string> = {
    [`${EVAL_CASE}/case.yaml`]: caseYaml(input),
    [`${EVAL_CASE}/scaffold.sh`]: SCAFFOLD,
  };
  for (const [path, text] of Object.entries(input.sample)) files[`${FIXTURE_DIR}/${path}`] = text;
  return files;
}
