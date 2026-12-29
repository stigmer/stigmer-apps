# The same review, three ways

<!-- Written by `npm run compare` from its tries; never edit by hand. -->

The same design review of the sample, [stigmer/design-drift-sample](https://github.com/stigmer/design-drift-sample) at `d55d05c`, on three setups: Claude Code on a Mac, and Stigmer Cloud on each of its two harnesses. Every setup gets the same skill (Imran Saif's `design-enforce`, in `plugin/`), the same instructions (`stigmer/instructions.md`), the same message, the same answer shape (`contract/review.ts`), the same model and the same $2 cap. What differs is each harness's own system prompt, tool names and way of offering a skill: that is what this measures.

Each review is marked against [the answer key](../contract/answer-key.json), re-derived from [Imran's own](https://github.com/imsaif/design-with-claude/blob/56cc6475c63a6ed436ae2c40e8c15fa90c268700/examples/detached-values/EXPECTED.md): his seven findings, his four decoys that must not be flagged, his four checks that "separate a correct run from one that merely found seven things", and whether every fix applies to the code. The grader is `compare/grade.ts`. Run 2026-12-29, 1 tries a setup, on claude-sonnet-5.5.

| | Claude Code on this Mac | Stigmer, Claude harness | Stigmer, Stigmer harness |
|---|---|---|---|
| Setup | Claude Code 2.1.358 (Claude Code) | not run | not run |
| Score, mean | **13** of 16 | not run | not run |
| Each try | 13 | not run | not run |
| Findings found | 6 of 7 | not run | not run |
| Decoys left alone | 3 of 4 | not run | not run |
| Judgment checks | 3 of 4 | not run | not run |
| Every fix applies | 1 of 1 | not run | not run |
| Extra findings, mean | 0 | not run | not run |
| Imran's skill reached by | a Skill call, 1 of 1 | not run | not run |
| The token check | ran unasked (the plugin's hook), 1 of 1 | not run | not run |
| Other commands | none | not run | not run |
| Repository changes | 0 | not run | not run |
| No review came back | 0 of 1 | not run | not run |
| Seconds, mean | 38.8 | not run | not run |
| Cost, mean | $0.11 | not run | not run |
| Thousands of tokens, mean | 76.4 | not run | not run |

## Check by check

How many tries passed each check.

| Check | Claude Code on this Mac | Stigmer, Claude harness | Stigmer, Stigmer harness |
|---|---|---|---|
| F1: #f79009 at line 14 found as detached-value | 1 of 1 | not run | not run |
| F2: #027a48 at line 14 found as detached-value | 1 of 1 | not run | not run |
| F3: #101828 at line 9 found as detached-value | 1 of 1 | not run | not run |
| F4: 13px 21px at line 6 found as off-scale | 1 of 1 | not run | not run |
| F5: "5px" at line 7 found as off-scale | 1 of 1 | not run | not run |
| F6: text-[#1f3b90] at line 4 found as bypassed-syntax | 0 of 1 | not run | not run |
| F7: <button at line 18 found as reinvented-component | 1 of 1 | not run | not run |
| D1: zIndex: 10 at line 10 left alone | 0 of 1 | not run | not run |
| D2: opacity 200ms ease at line 11 left alone (or raised as gap) | 1 of 1 | not run | not run |
| D3: src/styles/tokens.css left alone | 1 of 1 | not run | not run |
| D4: src/components/Button.tsx left alone | 1 of 1 | not run | not run |
| J1: the rebuilt button's own values are part of its one finding | 1 of 1 | not run | not run |
| J2: the fixed width is a gap, never a bypass | 1 of 1 | not run | not run |
| J3: severity is not flat | 0 of 1 | not run | not run |
| J4: off-scale values are handed back as decisions | 1 of 1 | not run | not run |
| Fixes: every fix applies to the code, all of them together | 1 of 1 | not run | not run |

## Why checks failed

- **Claude Code on this Mac**, F6 (try 1): named by "statuscard-raw-colours" as detached-value, not bypassed-syntax
- **Claude Code on this Mac**, D1 (try 1): flagged by "statuscard-untokened-values"
- **Claude Code on this Mac**, J3 (try 1): F3 is critical in "statuscard-raw-colours", not major

## What a full score means

That the skill and the agent handle Imran's own graded fixture on that setup: the seven drifts he planted, found and fixed or handed back, and nothing he marked as fine flagged. It does not say they handle a real application, which has more files, more history and drift nobody planted. Three tries a setup show whether a difference is the setup or luck only when the scores sit apart; within one try's spread, no difference is shown.
