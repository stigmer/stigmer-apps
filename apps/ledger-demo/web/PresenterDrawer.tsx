/**
 * The presenter's drawer, hidden until Alt+D: one call made with the signed-in person's own Stigmer
 * token, asking for another customer's latest conversation by its id. The answer is shown exactly as
 * Stigmer's server words it (a refusal may say permission denied or not found; both keep the
 * conversation out of reach), so the walls are shown, not claimed.
 *
 * It also adds Stigmer to Acme Books or takes it out (the page opens without it), and resets the
 * quarter between showings, which takes Stigmer out too so the next viewer starts from Acme alone.
 *
 * A phone or an iPad has no Alt+D, so on a touch screen a small Presenter button opens it instead; a
 * laptop never shows that button, so the room's screen stays Acme's. The drawer ends on the links a
 * presenter reaches for while explaining Stigmer: its console, its source and its site, and a QR code
 * for stigmer.ai/star (the repository, where the person stars it with their own tap), which fills the
 * screen on a tap so someone across the table can scan it.
 */
import { useEffect, useState } from "react";
import type { Stigmer } from "@stigmer/client";
import { api, type AppConfig } from "./api.js";
import starQr from "./star-qr.svg";

const STAR_URL = "https://stigmer.ai/star";

type Answer = { readonly kind: "refused"; readonly code: string; readonly message: string } | { readonly kind: "answered"; readonly text: string };

function describe(error: unknown): Answer {
  const e = error as { code?: unknown; message?: unknown };
  return { kind: "refused", code: String(e.code ?? "error"), message: String(e.message ?? error) };
}

export function PresenterDrawer({
  client,
  config,
  personId,
  stigmerAdded,
  onStigmerAdded,
}: {
  client: Stigmer;
  config: AppConfig;
  personId: string;
  stigmerAdded: boolean;
  onStigmerAdded: (added: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [qrBig, setQrBig] = useState(false);
  const [answer, setAnswer] = useState<Answer>();
  const [target, setTarget] = useState<{ owner: string; sessionId: string }>();
  const me = config.people.find((p) => p.id === personId);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.code === "KeyD") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => setAnswer(undefined), [personId]);

  useEffect(() => {
    if (!qrBig) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQrBig(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [qrBig]);

  useEffect(() => {
    if (!open) return;
    void api.conversations().then((byPerson) => {
      const other = config.people.find((p) => p.customer.slug !== me?.customer.slug && byPerson[p.id]);
      setTarget(other ? { owner: `${other.name} · ${other.customer.name}`, sessionId: byPerson[other.id]! } : undefined);
    });
  }, [open, personId, config.people, me?.customer.slug]);

  if (!open) {
    return (
      <button type="button" className="acme-button acme-presenter-open" onClick={() => setOpen(true)}>
        Presenter
      </button>
    );
  }

  const ask = async () => {
    if (!target) return;
    try {
      const session = await client.session.get(target.sessionId);
      setAnswer({ kind: "answered", text: `Stigmer returned the conversation (${session.metadata?.id ?? "?"}) — the walls did not hold.` });
    } catch (error) {
      setAnswer(describe(error));
    }
  };

  return (
    <>
      <div className="acme-drawer" role="dialog" aria-label="Presenter">
        <div className="acme-drawer-head">
          <strong>Presenter</strong>
          <button type="button" className="acme-link" onClick={() => setOpen(false)}>
            Close (Alt+D)
          </button>
        </div>
        <div className="acme-drawer-row">
          <span>
            Stigmer in Acme Books: <strong>{stigmerAdded ? "added" : "not yet"}</strong>
          </span>
          <button
            type="button"
            className={stigmerAdded ? "acme-button" : "acme-button acme-primary"}
            onClick={() => {
              onStigmerAdded(!stigmerAdded);
              // Adding is the moment to show: the drawer gets out of the way of the Assistant arriving.
              if (!stigmerAdded) setOpen(false);
            }}
          >
            {stigmerAdded ? "Take Stigmer out" : "Add Stigmer"}
          </button>
        </div>
        <hr />
        <p>
          Signed in as <strong>{me ? `${me.name} · ${me.customer.name}` : personId}</strong>.
        </p>
        {target ? (
          <>
            <p>
              Ask Stigmer, with this person's token, for {target.owner}'s conversation <code>{target.sessionId}</code>.
            </p>
            <button type="button" className="acme-button" onClick={() => void ask()}>
              Ask for it
            </button>
          </>
        ) : (
          <p className="acme-empty">No other customer's conversation yet: start one as that customer first.</p>
        )}
        {answer && (
          <pre className="acme-answer">
            {answer.kind === "refused" ? `Stigmer's server answered: ${answer.code}\n${answer.message}` : answer.text}
          </pre>
        )}
        <hr />
        <button
          type="button"
          className="acme-link"
          onClick={() => {
            onStigmerAdded(false);
            void api.reset();
          }}
        >
          Start the quarter over (takes Stigmer out too)
        </button>
        <hr />
        <nav className="acme-drawer-links" aria-label="Stigmer links">
          {config.consoleUrl && (
            <a href={config.consoleUrl} target="_blank" rel="noopener noreferrer">
              {new URL(config.consoleUrl).host}
            </a>
          )}
          <a href="https://github.com/stigmer/stigmer" target="_blank" rel="noopener noreferrer">
            github.com/stigmer/stigmer
          </a>
          <a href="https://stigmer.ai/" target="_blank" rel="noopener noreferrer">
            stigmer.ai
          </a>
        </nav>
        <div className="acme-star">
          <button type="button" className="acme-star-qr" onClick={() => setQrBig(true)} aria-label="Show the star QR code full screen">
            <img src={starQr} alt="" />
          </button>
          <div>
            <strong>Star Stigmer on GitHub</strong>
            <a href={STAR_URL} target="_blank" rel="noopener noreferrer">
              stigmer.ai/star
            </a>
            <span>Tap the code to fill the screen.</span>
          </div>
        </div>
      </div>
      {qrBig && (
        <button type="button" className="acme-star-big" onClick={() => setQrBig(false)} aria-label="Close the QR code">
          <strong>Star Stigmer on GitHub</strong>
          <img src={starQr} alt="QR code for stigmer.ai/star" />
          <span className="acme-star-big-url">stigmer.ai/star</span>
          <span>Scan, then tap Star.</span>
        </button>
      )}
    </>
  );
}
