// App.tsx: the design review page. A designer gives a GitHub repository and
// presses Review; the agent's steps show as they happen; the findings come
// back worst first on the left, and the chosen one's file, as it stands and
// with the fix, on the right. Apply and Undo change the code on the page at
// once, Apply all takes every finding the agent could fix itself but a rebuilt
// component, a decision records the designer's pick, Start over clears this
// review's applied and decided items to look at it again from the top, and
// Download saves the patch and the report, one file a button. Nothing is
// pushed anywhere.
//
// Every rule lives in `review/` and is proven by its tests; this file only
// draws it. What the designer applied and decided is kept in the browser's
// localStorage under the conversation's id, and `?session=<id>` in the address
// reopens a review, so a reload keeps the work.

import { useEffect, useMemo, useRef, useState } from "react";
import type { Finding } from "../contract/review.js";
import { applyAllChoice, applyFindings, applyOrder } from "../review/apply.js";
import {
  NO_CHOICES,
  type AnchoredReview,
  type AppConfig,
  type AskFrame,
  type Choices,
  type HarnessName,
  type ReviewFrame,
  type StepFrame,
} from "../review/model.js";
import { PATCH_FILE, patchFor } from "../review/patch.js";
import { findingStates, placeOf, REPORT_FILE, reportFor, stateWords, type FindingState } from "../review/report.js";
import { around, mapLine, sideBySide, type Row } from "../review/sides.js";
import { api, download, follow } from "./api.js";
import { SplitView } from "./SplitView.js";

const HARNESS_LABEL: Record<HarnessName, string> = { stigmer: "Stigmer", claude: "Claude" };

const choicesKey = (sessionId: string) => `design-review:${sessionId}`;

function loadChoices(sessionId: string): Choices {
  try {
    const raw = localStorage.getItem(choicesKey(sessionId));
    if (raw === null) return NO_CHOICES;
    const parsed = JSON.parse(raw) as Partial<Choices>;
    return { applied: Array.isArray(parsed.applied) ? parsed.applied.filter((x) => typeof x === "string") : [], decisions: parsed.decisions ?? {} };
  } catch {
    return NO_CHOICES;
  }
}

function sessionInAddress(): string | null {
  return new URLSearchParams(window.location.search).get("session");
}

function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The page. */
export function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [repo, setRepo] = useState("");
  const [ref, setRef] = useState("");
  const [harness, setHarness] = useState<HarnessName>("stigmer");
  const [sessionId, setSessionId] = useState<string | null>(sessionInAddress());
  const [running, setRunning] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [steps, setSteps] = useState<StepFrame[]>([]);
  const [asks, setAsks] = useState<AskFrame[]>([]);
  const [frame, setFrame] = useState<ReviewFrame | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const stopFollow = useRef<(() => void) | null>(null);

  useEffect(() => {
    api
      .config()
      .then((c) => {
        setConfig(c);
        setRepo(c.sample.repo);
        setRef(c.sample.commit);
      })
      .catch((e: unknown) => setProblem(String(e)));
  }, []);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);

  function watch(id: string) {
    stopFollow.current?.();
    setSteps([]);
    setAsks([]);
    setFrame(null);
    setProblem(null);
    setRunning(true);
    setStopping(false);
    stopFollow.current = follow(id, {
      onStep: (step) => {
        setSteps((all) => (all.some((s) => s.id === step.id) ? all.map((s) => (s.id === step.id ? step : s)) : [...all, step]));
        // An ask is over once its call stops waiting, whoever answered it: a reopened review replays
        // asks long answered, and the next step of that call clears them.
        if (step.state !== "waiting") setAsks((all) => all.filter((a) => a.toolUseId !== step.id));
      },
      onAsk: (ask) => setAsks((all) => (all.some((a) => a.toolUseId === ask.toolUseId) ? all : [...all, ask])),
      onReview: (f) => {
        setFrame(f);
        setAsks([]);
        setRunning(false);
      },
      onFailed: (p) => {
        setProblem(p);
        setRunning(false);
      },
    });
  }

  // A review named in the address is reopened: its log is read again, nothing is run.
  useEffect(() => {
    const id = sessionInAddress();
    if (id !== null) watch(id);
    return () => stopFollow.current?.();
  }, []);

  async function startReview() {
    setProblem(null);
    setFrame(null);
    setSteps([]);
    setRunning(true);
    setStartedAt(Date.now());
    try {
      const started = await api.start(repo, ref, harness);
      setSessionId(started.sessionId);
      window.history.replaceState(null, "", `?session=${encodeURIComponent(started.sessionId)}`);
      watch(started.sessionId);
    } catch (e) {
      setRunning(false);
      setProblem(e instanceof Error ? e.message : String(e));
    }
  }

  async function answer(ask: AskFrame, verdict: "allow" | "deny") {
    if (sessionId === null) return;
    try {
      await api.answer(sessionId, ask.toolUseId, verdict);
      setAsks((all) => all.filter((a) => a.toolUseId !== ask.toolUseId));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  }

  async function stop() {
    if (sessionId === null) return;
    setStopping(true);
    try {
      await api.stop(sessionId);
    } catch (e) {
      setStopping(false);
      setProblem(e instanceof Error ? e.message : String(e));
    }
  }

  const consoleLink = config?.consoleUrl && sessionId ? `${config.consoleUrl}/sessions/${encodeURIComponent(sessionId)}` : null;

  return (
    <div className="page">
      <header className="top">
        <h1>Design review</h1>
        <p className="lede">
          An agent reviews a repository for design drift with Imran Saif's <code>design-enforce</code>, on Stigmer.
        </p>
        <form
          className="start"
          onSubmit={(e) => {
            e.preventDefault();
            void startReview();
          }}
        >
          <label>
            Repository
            <input type="url" value={repo} onChange={(e) => setRepo(e.target.value)} required placeholder="https://github.com/owner/repo" />
          </label>
          <label className="ref">
            At
            <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="default branch" aria-describedby="ref-help" />
          </label>
          <span id="ref-help" className="visually-hidden">
            A branch, tag or commit; empty for the default branch.
          </span>
          <fieldset className="harness">
            <legend>Harness</legend>
            {(config?.harnesses ?? ["stigmer", "claude"]).map((h) => (
              <label key={h}>
                <input type="radio" name="harness" value={h} checked={harness === h} onChange={() => setHarness(h)} />
                {HARNESS_LABEL[h]}
              </label>
            ))}
          </fieldset>
          <button type="submit" className="primary" disabled={running || config === null}>
            Review
          </button>
        </form>
        {config !== null && (
          <p className="fine">
            {config.model}, at most ${config.maxCostUsd} a review, in the {config.org} organization.
          </p>
        )}
      </header>

      {(running || steps.length > 0) && frame === null && (
        <section className="progress" aria-label="What the agent is doing">
          <div className="progress-head">
            <h2>{running ? "Reviewing" : "Stopped"}</h2>
            {startedAt !== null && running && <span className="elapsed">{formatElapsed(now - startedAt)}</span>}
            {running && sessionId !== null && (
              <button type="button" onClick={() => void stop()} disabled={stopping}>
                {stopping ? "Stopping" : "Stop"}
              </button>
            )}
          </div>
          <ol className="steps" aria-live="polite">
            {steps.map((s) => (
              <li key={s.id} className={s.state}>
                {s.text}
              </li>
            ))}
            {running && steps.length === 0 && <li className="running">Starting the agent's computer and cloning the repository</li>}
          </ol>
          {asks.map((ask) => (
            <div key={ask.toolUseId} className="ask" role="alert">
              <p>
                <strong>{ask.text}.</strong> {ask.message}
              </p>
              {ask.preview !== "" && <pre>{ask.preview}</pre>}
              <div className="buttons">
                <button type="button" className="primary" onClick={() => void answer(ask, "allow")}>
                  Allow
                </button>
                <button type="button" onClick={() => void answer(ask, "deny")}>
                  Deny
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {problem !== null && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}

      {frame !== null && !frame.ok && (
        <p className="problem" role="alert">
          No review: {frame.problem}
        </p>
      )}

      {frame !== null && frame.ok && sessionId !== null && (
        <Results key={sessionId} sessionId={sessionId} anchored={frame.anchored} frame={frame} consoleLink={consoleLink} steps={steps} />
      )}

      {frame !== null && !frame.ok && consoleLink !== null && (
        <p>
          <a href={consoleLink} target="_blank" rel="noreferrer">
            Open the conversation in Stigmer
          </a>
        </p>
      )}
    </div>
  );
}

interface ResultsProps {
  readonly sessionId: string;
  readonly anchored: AnchoredReview;
  readonly frame: Extract<ReviewFrame, { ok: true }>;
  readonly consoleLink: string | null;
  readonly steps: readonly StepFrame[];
}

function Results({ sessionId, anchored, frame, consoleLink, steps }: ResultsProps) {
  const { review, sources, anchors, repo } = anchored;
  const [choices, setChoices] = useState<Choices>(() => loadChoices(sessionId));
  const ordered = useMemo(() => applyOrder(review.findings), [review]);
  const [selected, setSelected] = useState<string | null>(ordered[0]?.id ?? null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    localStorage.setItem(choicesKey(sessionId), JSON.stringify(choices));
  }, [sessionId, choices]);

  const chosen = useMemo(() => new Set(choices.applied), [choices]);
  const current = useMemo(() => applyFindings(sources, review.findings, chosen), [sources, review, chosen]);
  const states = useMemo(() => findingStates(anchored, choices), [anchored, choices]);
  const allChoice = useMemo(() => applyAllChoice(review, anchors), [review, anchors]);
  const finding = review.findings.find((f) => f.id === selected);

  const setApplied = (id: string, on: boolean) => {
    setNotice(null);
    setChoices((c) => ({ ...c, applied: on ? [...c.applied.filter((x) => x !== id), id] : c.applied.filter((x) => x !== id) }));
  };
  const decide = (id: string, option: string | null) =>
    setChoices((c) => {
      const decisions = { ...c.decisions };
      if (option === null) delete decisions[id];
      else decisions[id] = option;
      return { ...c, decisions };
    });

  function applyAll() {
    setChoices((c) => ({ ...c, applied: [...new Set([...c.applied, ...allChoice.ids])] }));
    const left = allChoice.leftForDesigner;
    setNotice(
      left.length === 0
        ? null
        : `Apply all left ${left.map((id) => `"${id}"`).join(", ")} for you: replacing a rebuilt component rewrites markup, so it takes its own Apply.`,
    );
  }

  // Clears only this review's choices; other reviews in the browser keep theirs.
  function startOver() {
    setChoices(NO_CHOICES);
    setSelected(ordered[0]?.id ?? null);
    setNotice("Started over: nothing applied or decided.");
  }
  const nothingChosen = choices.applied.length === 0 && Object.keys(choices.decisions).length === 0;

  // One file per click: Chrome holds a second download from one click behind a permission prompt.
  const patch = useMemo(() => patchFor(repo, sources, current.files), [repo, sources, current]);

  const usage = frame.usage;
  const applicable = review.findings.filter((f) => f.action === "apply").length;
  const decisions = review.findings.length - applicable;

  return (
    <section className="results" aria-label="The review">
      <div className="summary">
        <p>
          <strong>The token check</strong> (<code>{review.audit.tool}</code>): {review.audit.summary}
        </p>
        <p>
          <strong>The agent found {review.findings.length}</strong>: {applicable} it can fix, {decisions} for you to decide.
          {usage !== null && (
            <span className="fine">
              {" "}
              {usage.durationMs !== null && `${formatElapsed(usage.durationMs)}, `}
              {usage.totalTokens !== null && `${usage.totalTokens.toLocaleString()} tokens, `}
              {usage.estimatedCostUsd !== null && `about $${usage.estimatedCostUsd.toFixed(2)}`}
              {usage.model !== null && ` on ${usage.model}`}
            </span>
          )}
        </p>
        {steps.length > 0 && (
          <details>
            <summary>What the agent did ({steps.length} steps)</summary>
            <ol className="steps">
              {steps.map((s) => (
                <li key={s.id} className={s.state}>
                  {s.text}
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>

      <div className="columns">
        <div className="findings">
          <h2>Findings, worst first</h2>
          <ul>
            {ordered.map((f) => (
              <FindingCard
                key={f.id}
                finding={f}
                state={states[f.id] ?? { kind: "not-applied" }}
                selected={f.id === selected}
                decision={choices.decisions[f.id]}
                onSelect={() => setSelected(f.id)}
                onApply={(on) => setApplied(f.id, on)}
                onDecide={(option) => decide(f.id, option)}
                applied={chosen.has(f.id)}
              />
            ))}
          </ul>
          {review.skipped.length > 0 && (
            <details className="skipped">
              <summary>Looked at and left alone ({review.skipped.length})</summary>
              <ul>
                {review.skipped.map((s, i) => (
                  <li key={i}>
                    <strong>{s.what}</strong>: {s.why}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
        <div className="view">{finding === undefined ? <p>Pick a finding.</p> : <FindingView finding={finding} anchored={anchored} chosen={chosen} />}</div>
      </div>

      {notice !== null && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}

      <footer className="bar">
        <button type="button" onClick={applyAll} disabled={allChoice.ids.every((id) => chosen.has(id))}>
          Apply all
        </button>
        <button type="button" onClick={startOver} disabled={nothingChosen}>
          Start over
        </button>
        <button type="button" className="primary" onClick={() => download(PATCH_FILE, patch, "text/x-diff")} disabled={patch === ""}>
          Download the patch
        </button>
        <button type="button" onClick={() => download(REPORT_FILE, reportFor(anchored, choices), "text/markdown")}>
          Download the report
        </button>
        <span className="fine">
          {current.applied.length === 0
            ? "Nothing is applied yet."
            : `${PATCH_FILE}: ${current.applied.length} applied, for git apply at ${repo.commit.slice(0, 7)}. ${REPORT_FILE}: what was found, applied and decided.`}
        </span>
        {consoleLink !== null && (
          <a href={consoleLink} target="_blank" rel="noreferrer">
            Open in Stigmer
          </a>
        )}
      </footer>
    </section>
  );
}

interface FindingCardProps {
  readonly finding: Finding;
  readonly state: FindingState;
  readonly selected: boolean;
  readonly applied: boolean;
  readonly decision: string | undefined;
  readonly onSelect: () => void;
  readonly onApply: (on: boolean) => void;
  readonly onDecide: (option: string | null) => void;
}

function FindingCard({ finding: f, state, selected, applied, decision, onSelect, onApply, onDecide }: FindingCardProps) {
  return (
    <li className={`finding${selected ? " selected" : ""} ${state.kind}`}>
      <button type="button" className="pick" onClick={onSelect} aria-pressed={selected}>
        <span className="severity">{f.severity}</span> <span className="class">{f.class}</span>
        <span className="place">{placeOf(f)}</span>
      </button>
      <p className="why">{f.why}</p>
      {f.action === "decide" ? (
        <fieldset className="decide">
          <legend>Your decision</legend>
          {(f.options ?? []).map((option) => (
            <label key={option}>
              <input type="radio" name={`decide-${f.id}`} checked={decision === option} onChange={() => onDecide(option)} />
              {option}
            </label>
          ))}
          <label>
            <input type="radio" name={`decide-${f.id}`} checked={decision === undefined} onChange={() => onDecide(null)} />
            Not decided
          </label>
        </fieldset>
      ) : state.kind === "unmatched" ? (
        <p className="state">{stateWords(state)}. The page applies only an edit it finds in the code.</p>
      ) : (
        <div className="actions">
          {applied ? (
            <button type="button" onClick={() => onApply(false)}>
              Undo
            </button>
          ) : (
            <button
              type="button"
              className="primary"
              onClick={() => {
                onSelect();
                onApply(true);
              }}
            >
              Apply
            </button>
          )}
          <span className="state">{stateWords(state)}</span>
          {f.class === "reinvented-component" && !applied && <span className="fine">Replaces markup: Apply all leaves it to you.</span>}
        </div>
      )}
    </li>
  );
}

interface FindingViewProps {
  readonly finding: Finding;
  readonly anchored: AnchoredReview;
  readonly chosen: ReadonlySet<string>;
}

/** The chosen finding's files: before and after its edits, among the others applied; or where it is, for a decision. */
function FindingView({ finding: f, anchored, chosen }: FindingViewProps) {
  const { review, sources, anchors } = anchored;
  const applied = chosen.has(f.id);
  const without = useMemo(() => applyFindings(sources, review.findings, new Set([...chosen].filter((id) => id !== f.id))), [sources, review, chosen, f.id]);
  const withIt = useMemo(() => applyFindings(sources, review.findings, new Set([...chosen, f.id])), [sources, review, chosen, f.id]);
  const conflict = withIt.notApplied.find((n) => n.id === f.id);
  const anchor = anchors[f.id];

  if (sources[f.file] === undefined && (f.edits ?? []).every((e) => sources[e.file] === undefined)) {
    return <p className="problem">{f.file} is not in the repository at this commit, so there is nothing to show.</p>;
  }

  if (f.action === "decide" || anchor?.ok !== true || conflict !== undefined) {
    const original = sources[f.file] ?? "";
    const now = without.files[f.file] ?? original;
    const start = mapLine(original, now, f.startLine);
    const end = mapLine(original, now, f.endLine);
    return (
      <>
        {conflict !== undefined && <p className="problem">Not applied: {conflict.why}.</p>}
        <SplitView
          path={f.file}
          leftTitle="As it stands"
          rightTitle={f.action === "decide" ? "Your decision" : "No change"}
          rows={around(now, start, end)}
          marked={{ start, end }}
        />
      </>
    );
  }

  const files = [...new Set((f.edits ?? []).map((e) => e.file))];
  return (
    <>
      {files.map((path) => {
        const rows: Row[] = sideBySide(without.files[path] ?? "", withIt.files[path] ?? "");
        return (
          <SplitView
            key={path}
            path={path}
            leftTitle={applied ? "Before this fix" : "As it stands"}
            rightTitle={applied ? "Now, applied" : "With this fix"}
            rows={rows}
          />
        );
      })}
    </>
  );
}
