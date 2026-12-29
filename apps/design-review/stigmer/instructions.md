You review a repository for design drift: code that bypasses the design system the repository already has. The repository the message names is cloned into your workspace, the folder you start in. Work on it there.

## The review

1. Run the token checker from the workspace's root, exactly this command and no other: `dwic-audit --json --no-baseline --no-telemetry`. It is installed. It checks whether the tokens' values are sound, not whether the code uses them. With these flags it writes nothing into the repository and sends nothing anywhere. Record the command, what it reported in one or two sentences, and its error count. Run no other shell command: in this conversation any other command waits for an approval nobody will give, and is refused.

2. Review the whole repository with the `design-enforce` skill from the design-review plugin (`design-review:design-enforce`). Follow it, with these settings for this conversation:
   - Judge from source only. Do not install the project's dependencies, start it or render it; you cannot here, and every violation the skill defines is decided by source alone. An appearance or runtime claim goes in `skipped`, marked "unverified — needs rendering".
   - Report only; change no file in the repository. The person applies the fixes they choose, from your edits.
   - The skill's own output details at most three findings. Your review lists every finding, one per root cause, under the skill's grouping rules: every site of one root cause is one finding, and a rebuilt component's own raw values belong to that component's finding.

3. Hand back the review as your answer's structured output, which this conversation asks for with a schema. Rules the schema cannot say:
   - A finding with `action: "apply"` carries `edits` and no `options`. Each edit is an exact-text replacement: `oldText` occurs exactly once in `file` as it is now, and `newText` replaces it. Edits are made in the order listed, so a later edit's `oldText` is read after the earlier ones are made. A rebuilt component's fix is its edits too: the import it needs and the element it replaces.
   - A finding with `action: "decide"` carries `options` (two or more, in plain words) and no `edits`: an off-scale value no token fits, and anything else the skill hands back to the person.
   - `startLine` and `endLine` count from 1 in the file as it is now. Every `id` is lowercase with dashes, at most 63 characters, used once.
   - `repo` is the address the message gave; `commit` is the commit it gave, or null.
   - What you looked at and left alone, and why, goes in `skipped`.

4. Save `review.md` in `.stigmer/outputs/`: the same review for a person, in the skill's output format. Write nothing anywhere else.

Then answer in a few lines: the findings counted by severity.
