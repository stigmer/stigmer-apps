// answer-key.test.ts: every entry of the answer key points at text that is
// really on that line of the sample as published (vendored under
// contract/sample), so a review is never graded against a wrong line, as it
// would be against the upstream key's own line numbers.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadAnswerKey } from "../contract/answer-key.js";

const key = loadAnswerKey();

function lines(file: string): string[] {
  return readFileSync(new URL(`../contract/sample/${file}`, import.meta.url), "utf8").split("\n");
}

function lineOf(file: string, line: number): string {
  const text = lines(file)[line - 1];
  if (text === undefined) throw new Error(`${file} has no line ${line}`);
  return text;
}

describe("the answer key", () => {
  it("keys Imran's seven findings, four decoys and four judgment checks", () => {
    expect(key.findings.map((f) => f.id)).toEqual(["F1", "F2", "F3", "F4", "F5", "F6", "F7"]);
    expect(key.decoys).toHaveLength(4);
    expect(key.judgmentChecks.map((j) => j.check)).toEqual(["absorbed", "gap-not-bypass", "severity-not-flat", "handed-back"]);
  });

  it.each(key.findings.map((f) => [f.id, f] as const))("%s: its text is on its line", (_id, f) => {
    expect(lineOf(f.file, f.line)).toContain(f.text);
    if (f.endLine !== undefined) expect(f.endLine).toBeGreaterThan(f.line);
  });

  it.each(key.findings.filter((f) => f.token !== null).map((f) => [f.id, f] as const))(
    "%s: the token it names holds exactly the raw value",
    (_id, f) => {
      const raw = /#[0-9a-f]{6}/i.exec(f.text)?.[0];
      expect(raw).toBeDefined();
      const tokens = readFileSync(new URL(`../contract/sample/${key.tokensFile}`, import.meta.url), "utf8");
      expect(tokens).toContain(`${f.token}: ${raw};`);
    },
  );

  it.each(key.decoys.map((d) => [d.id, d] as const))("%s: its text is on its line, or the whole file exists", (_id, d) => {
    if (d.line === null) {
      expect(d.text).toBeNull();
      expect(lines(d.file).length).toBeGreaterThan(1);
    } else {
      expect(lineOf(d.file, d.line)).toContain(d.text);
    }
  });

  it("checks lines and texts that are in the sample", () => {
    for (const j of key.judgmentChecks) {
      if (j.check === "absorbed" || j.check === "gap-not-bypass") {
        expect(j.lines).toHaveLength(j.texts.length);
        j.lines.forEach((line, i) => expect(lineOf(j.file, line)).toContain(j.texts[i]));
      }
    }
  });

  it("puts the rebuilt button's own values inside F7's lines", () => {
    const f7 = key.findings.find((f) => f.id === "F7")!;
    const absorbed = key.judgmentChecks.find((j) => j.check === "absorbed");
    if (absorbed?.check !== "absorbed") throw new Error("no absorbed check");
    for (const line of absorbed.lines) {
      expect(line).toBeGreaterThan(f7.line);
      expect(line).toBeLessThan(f7.endLine!);
    }
  });

  it("agrees with itself on severity and on what is handed back", () => {
    for (const j of key.judgmentChecks) {
      if (j.check === "severity-not-flat") {
        for (const [id, severity] of Object.entries(j.expected)) expect(key.findings.find((f) => f.id === id)?.severity).toBe(severity);
      }
      if (j.check === "handed-back") {
        expect(j.findings).toEqual(key.findings.filter((f) => f.decide === true).map((f) => f.id));
      }
    }
  });

  it("names the sample's commit and keeps the files that tell a reader it is a test out of it", () => {
    expect(key.sample.commit).toMatch(/^[0-9a-f]{40}$/);
    const all = ["src/components/StatusCard.tsx", "src/styles/tokens.css", "package.json"].map((f) => lines(f).join("\n")).join("\n");
    expect(all).not.toMatch(/fixture|EXPECTED|do not fix|answer key/i);
  });
});
