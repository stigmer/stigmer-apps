// session-log.ts: hand-built session logs for the tests, in the shapes the
// SDK's `followSession` and `SessionLog` read: one event per log place, and a
// stream frame per event. Not a test itself (vitest runs only *.test.ts).

import { create, type MessageInitShape } from "@bufbuild/protobuf";
import { SessionEventSchema, type SessionEvent } from "@stigmer/apis/ai/stigmer/agentic/session/v1/event_pb";
import { StreamSessionEventsResponseSchema, type StreamSessionEventsResponse } from "@stigmer/apis/ai/stigmer/agentic/session/v1/io_pb";
import { SessionLog, type Turn } from "@stigmer/client";

export const RUN = "run_1";
export const SESSION = "ses_1";

export type EventInit = MessageInitShape<typeof SessionEventSchema>["event"];

/** One event of the review's run, at its place in the log. */
export function event(seq: number, init: EventInit): SessionEvent {
  return create(SessionEventSchema, { seq: BigInt(seq), sessionId: SESSION, runId: RUN, event: init });
}

export function frameOf(e: SessionEvent): StreamSessionEventsResponse {
  return create(StreamSessionEventsResponseSchema, { frame: { case: "event", value: e } });
}

/** Events numbered in order from 1. */
export function log(...inits: EventInit[]): SessionEvent[] {
  return inits.map((init, i) => event(i + 1, init));
}

/** The run's turn, folded from its events. */
export function turnOf(events: SessionEvent[]): Turn {
  const fold = new SessionLog();
  fold.apply(events);
  const turn = fold.snapshot().turns.find((t) => t.runId === RUN);
  if (turn === undefined) throw new Error("the log holds no turn of the run");
  return turn;
}
