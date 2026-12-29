// api.ts: the page's calls to its own server. Stigmer is never called from
// the browser: the server holds the key. Every request that changes anything
// is JSON, which the server requires along with the page's own Origin.

import type { AppConfig, AskFrame, HarnessName, ReviewedRepo, ReviewFrame, StepFrame } from "../review/model.js";

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `${path}: ${res.status}`);
  return body as T;
}

const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  config: () => call<AppConfig>("/api/config"),
  start: (repo: string, ref: string, harness: HarnessName) =>
    call<{ sessionId: string; repo: ReviewedRepo }>("/api/reviews", post({ repo, ...(ref.trim() === "" ? {} : { ref: ref.trim() }), harness })),
  answer: (sessionId: string, toolUseId: string, answer: "allow" | "deny") =>
    call<unknown>(`/api/reviews/${encodeURIComponent(sessionId)}/asks/${encodeURIComponent(toolUseId)}`, post({ answer })),
  stop: (sessionId: string) => call<unknown>(`/api/reviews/${encodeURIComponent(sessionId)}/stop`, post({})),
};

export interface FollowHandlers {
  readonly onStep: (step: StepFrame) => void;
  readonly onAsk: (ask: AskFrame) => void;
  readonly onReview: (frame: ReviewFrame) => void;
  readonly onFailed: (problem: string) => void;
}

/**
 * Follows a review's events. The stream reads the conversation from its
 * start, so it also reopens a finished review. Returns the function that
 * stops following.
 */
export function follow(sessionId: string, handlers: FollowHandlers): () => void {
  const source = new EventSource(`/api/reviews/${encodeURIComponent(sessionId)}/events`);
  const parse = (e: Event) => JSON.parse((e as MessageEvent<string>).data) as unknown;
  source.addEventListener("step", (e) => handlers.onStep(parse(e) as StepFrame));
  source.addEventListener("ask", (e) => handlers.onAsk(parse(e) as AskFrame));
  source.addEventListener("review", (e) => {
    source.close();
    handlers.onReview(parse(e) as ReviewFrame);
  });
  source.addEventListener("failed", (e) => {
    source.close();
    handlers.onFailed((parse(e) as { problem: string }).problem);
  });
  return () => source.close();
}

/** Saves text as a file in the person's downloads. */
export function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
