"use client";
// The panel under (or over) the paper: what was found, what you asked, the ask box, actions, the code.
import {
  ArrowCounterClockwiseIcon,
  CodeIcon,
  MagnifyingGlassIcon,
  MicrophoneIcon,
  PaperPlaneRightIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { motion, useReducedMotion } from "motion/react";
import { useState, type ReactNode } from "react";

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
};

export function Sheet({ view, className = "", children }: { view: PaperView; className?: string; children?: ReactNode }) {
  const reduce = useReducedMotion();
  const { paper, scan, scanning, ask, loadSaved, reset, remove, runScan } = view;
  const [showCode, setShowCode] = useState(false);
  const [asked, setAsked] = useState("");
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

  return (
    <motion.section
      className={`pt-sheet ${className}`}
      aria-label="What was found"
      initial={reduce ? false : { y: 60, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: "spring", bounce: 0, duration: 0.5 }}
    >
      <div className="pt-grab" aria-hidden />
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
            {paper.model === "saved" && <> · saved result (the live scan couldn&apos;t run)</>}
          </>
        )}
      </p>
      {paper.command && (
        <ol className="pt-said" aria-label="What you asked">
          {paper.command.split(THEN).map((c, i) => (
            <li key={i}>&ldquo;{c}&rdquo;</li>
          ))}
        </ol>
      )}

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
          <b>That scan didn&apos;t work.</b>
          Try again, or use the careful scan (slower, more exact).
          <code>{scan.error}</code>
        </div>
      )}

      <div className="pt-actions">
        {scanning ? (
          <button className="pt-btn" onClick={scan.cancel}>
            Stop
          </button>
        ) : (
          <>
            {scan.status === "error" && (
              <button className="pt-btn is-ink" onClick={() => runScan(paper)}>
                <ArrowCounterClockwiseIcon weight="bold" /> Try again
              </button>
            )}
            {scan.status === "error" && isSample && (
              <button className="pt-btn" onClick={loadSaved}>
                Use the saved result
              </button>
            )}
            {scan.status === "done" && (
              <button className="pt-btn" onClick={reset}>
                <ArrowCounterClockwiseIcon weight="bold" /> Reset
              </button>
            )}
            <button className="pt-btn" onClick={() => runScan(paper, "gemini-4-hydrogen")}>
              <MagnifyingGlassIcon weight="bold" /> Careful scan
            </button>
            <button className="pt-btn" onClick={remove} aria-label="Delete this paper">
              <TrashIcon weight="bold" />
            </button>
          </>
        )}
      </div>

      <button className="pt-switch" role="switch" aria-checked={showCode} onClick={() => setShowCode(!showCode)}>
        <CodeIcon weight="bold" /> See the OpenUI code
        <span className="sw" aria-hidden />
      </button>
      {showCode && <CodeView code={program} streaming={scanning} />}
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
