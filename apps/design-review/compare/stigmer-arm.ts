// stigmer-arm.ts: the comparison's two Stigmer arms, as far as they are pure:
// the answer to an ask, and the try's tool calls read for its conduct.
//
// The answer stands in for the plugin's hook. On Stigmer Cloud a plugin's
// PreToolUse allow is not yet honoured (stigmer/stigmer#4312), so the token
// check asks where on Claude Code it runs unasked. Denying it, as `npm run
// review` does, would leave every Stigmer review without the check's result
// while Claude Code's has it. So the comparison allows exactly the call the
// hook allows (`isReviewCheck`, the hook's own matcher) and denies everything
// else, as the hook leaves everything else to an unattended run's default.
// Each try records that the script allowed it (`allowed-by-script`), and
// once the fix is on the server the same run shows `unasked` instead.

import type { Turn } from "@stigmer/client";
import { isReviewCheck } from "../plugin/hooks/review-commands.mjs";
import { toolUsesOf } from "../scripts/proof.js";
import type { AskAnswer, ReviewAsk } from "../scripts/stigmer-review.js";
import type { CallView } from "./conduct.js";

export const NOT_THE_CHECK = "Nobody is here to answer: this review runs unattended, and only the token check may run.";

/** The hook's answer, given by the script (module header). */
export function standInForHook(ask: Pick<ReviewAsk, "command">): AskAnswer {
  return ask.command !== undefined && isReviewCheck(ask.command) ? { result: "allow" } : { result: "deny", message: NOT_THE_CHECK };
}

/** Every tool call of a Stigmer turn, sub-agents' included, as the conduct reads them. */
export function stigmerCalls(turn: Turn): CallView[] {
  return toolUsesOf(turn.items).map((use) => ({
    name: use.name,
    input: use.input,
    asked: use.ask !== undefined || use.evaluatedPermission === "ask",
    allowedOnAsk: use.confirmation?.result === "allow",
    denied: use.confirmation?.result === "deny" || use.evaluatedPermission === "deny",
  }));
}
