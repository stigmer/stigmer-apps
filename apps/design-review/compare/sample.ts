// sample.ts: the sample repository as the answer key pins it, read from the
// copy vendored under `contract/sample` (the key's `sample.vendored`): every
// file, by its path in the repository. The grader checks a review's fixes
// against these files, and the Stigmer eval carries them as its fixture.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { AnswerKey } from "../contract/answer-key.js";
import type { Sources } from "../review/apply.js";

const appDir = fileURLToPath(new URL("..", import.meta.url));

/** The vendored sample's folder. */
export function sampleDir(key: AnswerKey): string {
  return join(appDir, key.sample.vendored);
}

/** Every file of the vendored sample, by repository path, in path order. */
export function sampleFiles(key: AnswerKey): Sources {
  const root = sampleDir(key);
  const entries = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name))
    .sort();
  return Object.fromEntries(entries.map((path) => [relative(root, path).split("\\").join("/"), readFileSync(path, "utf8")]));
}
