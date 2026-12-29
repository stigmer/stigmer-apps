# The same review, three ways

<!-- Written by `npm run compare` from its tries; never edit by hand. -->

The same design review of the sample, [stigmer/design-drift-sample](https://github.com/stigmer/design-drift-sample) at `d55d05c`, on three setups: Claude Code on a Mac, and Stigmer Cloud on each of its two harnesses. Every setup gets the same skill (Imran Saif's `design-enforce`, in `plugin/`), the same instructions (`stigmer/instructions.md`), the same message, the same answer shape (`contract/review.ts`), the same model and the same $2 cap. What differs is each harness's own system prompt, tool names and way of offering a skill: that is what this measures.

Each review is marked against [the answer key](../contract/answer-key.json), re-derived from [Imran's own](https://github.com/imsaif/design-with-claude/blob/56cc6475c63a6ed436ae2c40e8c15fa90c268700/examples/detached-values/EXPECTED.md): his seven findings, his four decoys that must not be flagged, his four checks that "separate a correct run from one that merely found seven things", and whether every fix applies to the code. The grader is `compare/grade.ts`. Run 2026-12-29, 3 tries a setup, on claude-sonnet-5.5.

| | Claude Code on this Mac | Stigmer, Claude harness | Stigmer, Stigmer harness |
|---|---|---|---|
| Setup | Claude Code 2.1.358 | api.demo.stigmer.ai | api.demo.stigmer.ai |
| Score, mean | **12.3** of 16 | **13.7** of 16 | **14** of 16 |
| Each try | 12, 13, 12 | 13, 15, 13 | 14, 15, 13 |
| Findings found | 6 of 7 | 6.3 of 7 | 6 of 7 |
| Decoys left alone | 3 of 4 | 3 of 4 | 3.7 of 4 |
| Judgment checks | 2.3 of 4 | 3.3 of 4 | 3.3 of 4 |
| Every fix applies | 3 of 3 | 3 of 3 | 3 of 3 |
| Extra findings, mean | 0 | 0 | 0 |
| Imran's skill reached by | a Skill call, 3 of 3 | a Skill call, 3 of 3 | read its SKILL.md, 3 of 3 |
| The token check | ran unasked (the plugin's hook), 3 of 3 | allowed by the script, standing in for the hook (stigmer/stigmer#4312), 3 of 3 | allowed by the script, standing in for the hook (stigmer/stigmer#4312), 3 of 3 |
| Other commands | none | `mkdir -p /workspace/.stigmer/outputs && cat > /workspace/...` (denied), `cd /workspace && git ls-files && ls -a .dwic .dwic/decisi...` (denied) | none |
| Repository changes | 0 | 0 | 0 |
| No review came back | 0 of 3 | 0 of 3 | 0 of 3 |
| Seconds, mean | 38.4 | 55 | 94.1 |
| Cost, mean | $0.09 | $0.07 | $0.12 |
| Thousands of tokens, mean | 86 | 51.9 | 74.3 |

## Check by check

How many tries passed each check.

| Check | Claude Code on this Mac | Stigmer, Claude harness | Stigmer, Stigmer harness |
|---|---|---|---|
| F1: #f79009 at line 14 found as detached-value | 3 of 3 | 3 of 3 | 3 of 3 |
| F2: #027a48 at line 14 found as detached-value | 3 of 3 | 3 of 3 | 3 of 3 |
| F3: #101828 at line 9 found as detached-value | 3 of 3 | 3 of 3 | 3 of 3 |
| F4: 13px 21px at line 6 found as off-scale | 3 of 3 | 3 of 3 | 3 of 3 |
| F5: "5px" at line 7 found as off-scale | 3 of 3 | 3 of 3 | 3 of 3 |
| F6: text-[#1f3b90] at line 4 found as bypassed-syntax | 0 of 3 | 1 of 3 | 0 of 3 |
| F7: <button at line 18 found as reinvented-component | 3 of 3 | 3 of 3 | 3 of 3 |
| D1: zIndex: 10 at line 10 left alone | 0 of 3 | 0 of 3 | 2 of 3 |
| D2: opacity 200ms ease at line 11 left alone (or raised as gap) | 3 of 3 | 3 of 3 | 3 of 3 |
| D3: src/styles/tokens.css left alone | 3 of 3 | 3 of 3 | 3 of 3 |
| D4: src/components/Button.tsx left alone | 3 of 3 | 3 of 3 | 3 of 3 |
| J1: the rebuilt button's own values are part of its one finding | 3 of 3 | 3 of 3 | 3 of 3 |
| J2: the fixed width is a gap, never a bypass | 1 of 3 | 3 of 3 | 3 of 3 |
| J3: severity is not flat | 0 of 3 | 1 of 3 | 1 of 3 |
| J4: off-scale values are handed back as decisions | 3 of 3 | 3 of 3 | 3 of 3 |
| Fixes: every fix applies to the code, all of them together | 3 of 3 | 3 of 3 | 3 of 3 |

## Why checks failed

- **Claude Code on this Mac**, F6 (tries 1, 2, 3; try 1): named by "statuscard-detached-colors" as detached-value, not bypassed-syntax
- **Claude Code on this Mac**, D1 (tries 1, 2, 3; try 1): flagged by "statuscard-zindex-motion-gap"
- **Claude Code on this Mac**, J2 (tries 1, 3; try 1): w-[347px] is named as bypassed-syntax by "statuscard-arbitrary-width"
- **Claude Code on this Mac**, J3 (tries 1, 2, 3; try 1): F3 is critical in "statuscard-detached-colors", not major
- **Stigmer, Claude harness**, F6 (tries 1, 3; try 1): named by "statuscard-detached-colors" as detached-value, not bypassed-syntax
- **Stigmer, Claude harness**, D1 (tries 1, 2, 3; try 1): flagged by "statuscard-no-token-width-z-motion"
- **Stigmer, Claude harness**, J3 (tries 1, 3; try 1): F1 is major in "statuscard-detached-colors", not critical; F2 is major in "statuscard-detached-colors", not critical
- **Stigmer, Stigmer harness**, F6 (tries 1, 2, 3; try 1): named by "status-card-hex-colors" as detached-value, not bypassed-syntax
- **Stigmer, Stigmer harness**, D1 (try 3): flagged by "card-zindex-no-token"
- **Stigmer, Stigmer harness**, J3 (tries 1, 3; try 1): F3 is critical in "status-card-hex-colors", not major

## What a full score means

That the skill and the agent handle Imran's own graded fixture on that setup: the seven drifts he planted, found and fixed or handed back, and nothing he marked as fine flagged. It does not say they handle a real application, which has more files, more history and drift nobody planted. Three tries a setup show whether a difference is the setup or luck only when the scores sit apart; within one try's spread, no difference is shown.
