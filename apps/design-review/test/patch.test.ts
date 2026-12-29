// patch.test.ts: the downloaded patch is one `git apply` accepts: run on a
// copy of the vendored sample (the files at the reviewed commit), it applies,
// and leaves exactly the files the page showed.

import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { applyAllChoice, applyFindings } from "../review/apply.js";
import { PATCH_FILE, patchFor } from "../review/patch.js";
import { CARD, sampleAnchored } from "./sample-review.js";

const sampleDir = fileURLToPath(new URL("../contract/sample", import.meta.url));

function gitApply(dir: string, ...args: string[]) {
  return spawnSync("git", ["apply", ...args, PATCH_FILE], { cwd: dir, encoding: "utf8" });
}

describe("patchFor", () => {
  const anchored = sampleAnchored();
  const { review, sources, repo } = anchored;

  it("is empty when nothing is applied", () => {
    expect(patchFor(repo, sources, sources)).toBe("");
  });

  it("names the repository and the commit first, then one a/ b/ diff per changed file", () => {
    const { files } = applyFindings(sources, review.findings, new Set(["warning-colour"]));
    const patch = patchFor(repo, sources, files);
    expect(patch.split("\n")[0]).toBe(`Design review of ${repo.url} at ${repo.commit}: apply with git apply ${PATCH_FILE} at that commit.`);
    expect(patch).toContain(`--- a/${CARD}\n+++ b/${CARD}\n`);
    expect(patch).toContain('-      <span style={{ color: status === "warn" ? "#f79009" : "#027a48" }}>');
  });

  it("applies with git apply to the files at the reviewed commit, and leaves the files the page showed", () => {
    const { ids } = applyAllChoice(review, anchored.anchors);
    const { files } = applyFindings(sources, review.findings, new Set([...ids, "dismiss-button"]));
    const dir = mkdtempSync(join(tmpdir(), "design-review-patch-"));
    cpSync(sampleDir, dir, { recursive: true });
    writeFileSync(join(dir, PATCH_FILE), patchFor(repo, sources, files));

    const check = gitApply(dir, "--check");
    expect(check.stderr).toBe("");
    expect(check.status).toBe(0);
    expect(gitApply(dir).status).toBe(0);
    expect(readFileSync(join(dir, CARD), "utf8")).toBe(files[CARD]);
  });

  it("is refused by git apply on files that are not the reviewed ones", () => {
    const { files } = applyFindings(sources, review.findings, new Set(["text-colour"]));
    const dir = mkdtempSync(join(tmpdir(), "design-review-patch-"));
    cpSync(sampleDir, dir, { recursive: true });
    writeFileSync(join(dir, CARD), sources[CARD]!.replace('color: "#101828"', 'color: "#000000"'));
    writeFileSync(join(dir, PATCH_FILE), patchFor(repo, sources, files));
    expect(gitApply(dir, "--check").status).not.toBe(0);
  });
});
