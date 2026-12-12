"use client";
// The panel under (or over) the paper: what was found, what you asked, the ask box, actions, the code.
import {
  ArrowCounterClockwiseIcon,
  CircleNotchIcon,
  CodeIcon,
  LightningIcon,
  MagnifyingGlassIcon,
  MicrophoneIcon,
  PaperPlaneRightIcon,
  ShareNetworkIcon,
  TrashIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { findLayer, readInks, shareResult } from "../share";
import { readHeader } from "../store";
import { THEN, type PaperView } from "../usePaper";
import { useSpeech } from "../useSpeech";
import { CodeView } from "./CodeView";
import { kindLabel, MODEL_LABEL, summarize, totalControls } from "./summary";

const ASK_HINT: Record<string, string> = {
  bill: "split it 3 ways, I had the paneer",
  recipe: "make it for 6, I have no eggs",
  pattern: "I'm knitting the large size",
  workout: "my max is 90 kg now",
  menu: "I'll have the carbonara and a tiramisù, in pounds",
  "price-list": "3 of the first, 2 of the second, in euros",
};

/** Show the server's message only when it is short and plain text (no JSON, markup or stack traces). */
function plainServerMessage(raw: string | null): string | null {
  const t = (raw ?? "").trim();
  if (!t || t.length > 120 || /[{}<>]|\n|https?:|\bat \S+:\d+/.test(t)) return null;
  return t;
}

export function Sheet({ view, className = "", children }: { view: PaperView; className?: string; children?: ReactNode }) {
  const reduce = useReducedMotion();
  const { paper, scan, scanning, ask, loadSaved, reset, remove, runScan, run, fellBack } = view;
  const [showCode, setShowCode] = useState(false);
  const [asked, setAsked] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const timers = useRef<{ del?: ReturnType<typeof setTimeout>; note?: ReturnType<typeof setTimeout> }>({});
  // The text of every Ink right after the scan, so a share can tell which numbers the person changed.
  const baseline = useRef<string[] | null>(null);
  const isDone = scan.status === "done";
  const untouched = Object.keys(run.initial).length === 0;
  useEffect(() => {
    baseline.current = null;
    if (!isDone || !untouched) return;
    const t = setTimeout(() => {
      const layer = findLayer();
      baseline.current = layer ? readInks(layer) : null;
    }, 800);
    return () => clearTimeout(t);
  }, [isDone, untouched, run.key]);
  useEffect(() => {
    const t = timers.current;
    return () => {
      clearTimeout(t.del);
      clearTimeout(t.note);
    };
  }, []);
  const speech = useSpeech((said) => {
    setAsked("");
    ask(said);
  });
  const canSpeak = speech.state === "idle" || speech.state === "listening";
  if (!paper) return null;

  const program = scan.program;
  const parts = summarize(program);
  const n = totalControls(program);
  const { kind, title } = readHeader(program);
  const isSample = paper.source.startsWith("sample:");
  const isSaved = paper.model === "saved";

  function onDelete() {
    if (!confirmDelete) {
      setConfirmDelete(true);
      clearTimeout(timers.current.del);
      timers.current.del = setTimeout(() => setConfirmDelete(false), 3000);
      return;
    }
    clearTimeout(timers.current.del);
    void remove();
  }

  function say(text: string) {
    setShareNote(text);
    clearTimeout(timers.current.note);
    timers.current.note = setTimeout(() => setShareNote(null), 4000);
  }

  async function onShare() {
    if (!paper || sharing) return;
    setSharing(true);
    try {
      const out = await shareResult({ frame: paper.frame, title: title || paper.title, baseline: baseline.current });
      if (out.how === "saved") say(out.copied ? "Image saved, text copied" : "Image saved");
      else if (out.how === "shared") say("Shared");
    } catch {
      say("Could not make the picture. Try again.");
    } finally {
      setSharing(false);
    }
  }

  const serverMessage = plainServerMessage(scan.error);
  const nothingFound = scan.error?.startsWith("Nothing on this paper") ?? false;

  return (
    <motion.section
      className={`pt-sheet ${className}`}
      aria-label="What was found"
      initial={reduce ? false : { y: 60, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: "spring", bounce: 0, duration: 0.5 }}
    >
      <div className="pt-sheetbar">
        <div className="pt-grab" aria-hidden />
        <button className="pt-codebtn" aria-expanded={showCode} onClick={() => setShowCode(!showCode)}>
          <CodeIcon weight="bold" /> OpenUI code
        </button>
      </div>
      <h1>
        {program ? kindLabel(kind) : "Reading the paper"}
        {parts.map((p, i) => (
          <span key={p}>
            {" · "}
            {i === 0 ? <mark>{p}</mark> : p}
          </span>
        ))}
      </h1>
      <p className="pt-meta">
        {scanning ? (
          n ? (
            <>Pinning controls onto the paper as the model writes them.</>
          ) : (
            <>Looking for numbers, steps and anything worth changing.</>
          )
        ) : (
          <>
            <b>{title || paper.title}</b>
            {paper.seconds && paper.model && paper.model !== "saved" && (
              <>
                {" · "}made live in {paper.seconds.toFixed(1)} s by {MODEL_LABEL[paper.model] ?? paper.model}
              </>
            )}
            {isSaved && <> · Saved scan</>}
          </>
        )}
      </p>
      {!scanning && isSaved && fellBack && (
        <p className="pt-soft">The live scan didn&apos;t work, so this is the saved scan.</p>
      )}
      {!scanning && scan.partial && (
        <p className="pt-soft">
          <WarningIcon weight="bold" /> The scan was cut short, so some of the paper may be missing.
        </p>
      )}
      {paper.command && (
        <ol className="pt-said" aria-label="What you asked">
          {paper.command.split(THEN).map((c, i) => (
            <li key={i}>&ldquo;{c}&rdquo;</li>
          ))}
        </ol>
      )}

      {showCode && <CodeView code={program} streaming={scanning} />}

      {children}

      {!scanning && (
        <form
          className="pt-ask"
          onSubmit={(e) => {
            e.preventDefault();
            ask(asked);
            setAsked("");
          }}
        >
          <input
            value={speech.state === "listening" ? speech.text || "Listening…" : asked}
            onChange={(e) => setAsked(e.target.value)}
            readOnly={speech.state === "listening"}
            placeholder={ASK_HINT[kind] ?? "Ask for something on this paper"}
            aria-label="Ask for something on this paper"
            maxLength={300}
          />
          {canSpeak && (
            <button
              type="button"
              className={`pt-sq pt-mic${speech.state === "listening" ? " is-on" : ""}`}
              aria-label={speech.state === "listening" ? "Stop listening" : "Say it"}
              aria-pressed={speech.state === "listening"}
              onClick={() => (speech.state === "listening" ? speech.stop() : speech.start())}
            >
              <MicrophoneIcon weight="bold" />
            </button>
          )}
          <button className="pt-sq" aria-label="Ask" disabled={!asked.trim()}>
            <PaperPlaneRightIcon weight="bold" />
          </button>
        </form>
      )}

      {scan.status === "error" && (
        <div className="pt-err" role="alert">
          <b>{nothingFound ? "Nothing to make live here." : "That scan didn\u2019t work."}</b>
          <p>
            {nothingFound
              ? scan.error
              : "Try again, or use the slower, exact scan."}
          </p>
          {!nothingFound && serverMessage && <small>{serverMessage}</small>}
        </div>
      )}

      <div className="pt-actions">
        {scanning ? (
          <button className="pt-btn" onClick={scan.cancel}>
            Stop
          </button>
        ) : (
          <>
            {isDone && n > 0 && (
              <button className="pt-btn is-primary" onClick={onShare} disabled={sharing}>
                {sharing ? <CircleNotchIcon weight="bold" className="pt-spin" /> : <ShareNetworkIcon weight="bold" />}
                {sharing ? "Making the picture…" : "Share result"}
              </button>
            )}
            {(scan.status === "error" || scan.status === "cancelled") && (
              <button className="pt-btn is-primary" onClick={() => runScan(paper)}>
                <ArrowCounterClockwiseIcon weight="bold" /> {scan.status === "error" ? "Try again" : "Scan again"}
              </button>
            )}
            {isSample && isSaved && scan.status !== "error" && (
              <button className="pt-btn is-ink" onClick={() => runScan(paper)}>
                <LightningIcon weight="bold" /> Scan it live
              </button>
            )}
            {scan.status === "error" && isSample && (
              <button className="pt-btn" onClick={() => void loadSaved()}>
                Use the saved scan
              </button>
            )}
            {scan.status === "done" && (
              <button className="pt-btn" onClick={reset}>
                <ArrowCounterClockwiseIcon weight="bold" /> Reset
              </button>
            )}
            <button className="pt-btn" onClick={() => runScan(paper, "gemini-4-hydrogen")}>
              <MagnifyingGlassIcon weight="bold" /> Slower, exact scan
            </button>
            <button
              className={`pt-btn is-quiet${confirmDelete ? " is-danger" : ""}`}
              onClick={onDelete}
              aria-label={confirmDelete ? "Tap again to delete this paper" : "Delete this paper"}
            >
              <TrashIcon weight="bold" />
              {confirmDelete && "Tap again to delete"}
            </button>
          </>
        )}
      </div>
      <p className="pt-say" role="status" aria-live="polite">
        {shareNote}
      </p>
    </motion.section>
  );
}

/** "11 controls live" / "reading 1.6 s": the stamp on top of the paper. */
export function Stamp({ view }: { view: PaperView }) {
  const { scan, scanning, elapsed } = view;
  const n = totalControls(scan.program);
  return (
    <span className="pt-stamp" aria-live="polite">
      {scanning ? (
        <>
          <b>{n ? `${n} pinned` : "reading"}</b> {elapsed.toFixed(1)} s
        </>
      ) : scan.status === "done" ? (
        <>
          <b>{n}</b> controls live
        </>
      ) : (
        "not live"
      )}
    </span>
  );
}
