// patch.ts: the applied findings as a patch a developer applies to the
// repository with `git apply`, made in the browser from the same functions the
// tests run.
//
// One unified diff per changed file (`diff`'s `createTwoFilesPatch`, with the
// `a/` and `b/` prefixes `git apply` strips by default), after a first line
// naming the repository and the commit it applies to; `git apply` reads
// nothing before a file's `---` header. `patch.test.ts` runs `git apply
// --check` on it against the vendored sample.

import { createTwoFilesPatch } from "diff";
import { changedFiles, type Sources } from "./apply.js";
import type { ReviewedRepo } from "./model.js";

/** The patch's file name when it is downloaded. */
export const PATCH_FILE = "changes.patch";

/** The patch from the reviewed sources to the files with the applied findings; "" when nothing changed. */
export function patchFor(repo: ReviewedRepo, sources: Sources, files: Sources): string {
  const changed = changedFiles(sources, files);
  if (changed.length === 0) return "";
  const body = changed
    .map(({ path, before, after }) => createTwoFilesPatch(`a/${path}`, `b/${path}`, before, after, undefined, undefined, { context: 3 }))
    .join("");
  return `Design review of ${repo.url} at ${repo.commit}: apply with git apply ${PATCH_FILE} at that commit.\n${body}`;
}
