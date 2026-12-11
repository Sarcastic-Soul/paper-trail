"use client";
// One paper: the photo with its live overlay, plus the sheet (what was found, the code, actions).
// A paper without a program is scanned on open; a saved one is replayed with its saved state.
import {
  ArrowCounterClockwiseIcon,
  ArrowLeftIcon,
  CodeIcon,
  EyeIcon,
  EyeSlashIcon,
  MagnifyingGlassIcon,
  MicrophoneIcon,
  PaperPlaneRightIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { plainFrame } from "../image";
import { SAMPLES } from "../samples";
import { papers, readHeader, type SavedPaper } from "../store";
import { useScan, type ScanModel } from "../useScan";
import { useSpeech } from "../useSpeech";
import { CodeView } from "./CodeView";
import { Stage } from "./Stage";
import { kindLabel, MODEL_LABEL, summarize, totalControls } from "./summary";

const THEN = " — then: ";

const ASK_HINT: Record<string, string> = {
  bill: "split it 3 ways, I had the paneer",
  recipe: "make it for 6, I have no eggs",
  pattern: "I'm knitting the large size",
  workout: "my max is 90 kg now",
};

function useElapsed(running: boolean) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!running) return;
    const t0 = performance.now();
    const id = setInterval(() => setT((performance.now() - t0) / 1000), 100);
    return () => {
      clearInterval(id);
      setT(0);
    };
  }, [running]);
  return t;
}

export function Lens({ id }: { id: string }) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const scan = useScan();
  const [paper, setPaper] = useState<SavedPaper | null | undefined>(undefined);
  const [run, setRun] = useState({ key: 0, initial: {} as Record<string, unknown> });
  const [showCode, setShowCode] = useState(false);
  const [overlay, setOverlay] = useState(true);
  const paperRef = useRef<SavedPaper | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scanning = scan.status === "scanning";
  const elapsed = useElapsed(scanning);
  const { scan: startScan, replay, cancel } = scan;

  const keep = useCallback((p: SavedPaper) => {
    paperRef.current = p;
    setPaper(p);
  }, []);

  const runScan = useCallback(
    async (p: SavedPaper, model: ScanModel = "kimi-k3.1-pro") => {
      setRun((r) => ({ key: r.key + 1, initial: {} }));
      const t0 = performance.now();
      const program = await startScan(p.frame.url, { model, command: p.command });
      if (!program) return;
      const next: SavedPaper = {
        ...p,
        ...readHeader(program),
        program,
        state: {},
        model,
        seconds: (performance.now() - t0) / 1000,
        updatedAt: Date.now(),
      };
      await papers.put(next);
      keep(next);
    },
    [startScan, keep],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      const p = await papers.get(id);
      if (!alive) return;
      paperRef.current = p ?? null;
      setPaper(p ?? null);
      if (!p) return;
      if (p.program) {
        setRun((r) => ({ key: r.key + 1, initial: p.state }));
        replay(p.program);
      } else {
        void runScan(p);
      }
    })();
    return () => {
      alive = false;
      cancel();
    };
  }, [id, replay, cancel, runScan]);

  // Save control values (servings, ticked lines…) shortly after they change.
  const onState = useCallback((state: Record<string, unknown>) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const p = paperRef.current;
      if (!p?.program) return;
      const next = { ...p, state, updatedAt: Date.now() };
      paperRef.current = next;
      void papers.put(next);
    }, 400);
  }, []);
  useEffect(() => () => void (saveTimer.current && clearTimeout(saveTimer.current)), []);

  // Ask for something about this paper: the same photo is scanned again with the request.
  const [asked, setAsked] = useState("");
  function ask(command: string) {
    const p = paperRef.current;
    const c = command.trim();
    if (!p || !c) return;
    // Follow-ups build on what was asked before ("…I had the paneer" + "we're 4 now").
    const next = { ...p, command: p.command ? `${p.command}${THEN}${c}` : c };
    keep(next);
    setAsked("");
    void runScan(next);
  }
  const speech = useSpeech(ask);
  const canSpeak = speech.state === "idle" || speech.state === "listening";

  async function loadSaved() {
    const p = paperRef.current;
    const sample = SAMPLES.find((s) => `sample:${s.id}` === p?.source);
    if (!p || !sample) return;
    const [frame, program] = await Promise.all([plainFrame(sample.image), fetch(sample.program).then((r) => r.text())]);
    const next: SavedPaper = { ...p, ...readHeader(program), frame, program, state: {}, model: "saved", updatedAt: Date.now() };
    await papers.put(next);
    keep(next);
    setRun((r) => ({ key: r.key + 1, initial: {} }));
    replay(program);
  }

  // A sample whose live scan can't run (no network, no key, rate limit) falls back to its saved result,
  // so the demo never dead-ends.
  const triedSaved = useRef(false);
  useEffect(() => {
    if (scan.status !== "error" || triedSaved.current || !paperRef.current?.source.startsWith("sample:")) return;
    triedSaved.current = true;
    void loadSaved();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadSaved only reads refs
  }, [scan.status]);

  function reset() {
    const p = paperRef.current;
    if (!p) return;
    keep({ ...p, state: {} });
    void papers.put({ ...p, state: {}, updatedAt: Date.now() });
    setRun((r) => ({ key: r.key + 1, initial: {} }));
  }

  async function remove() {
    await papers.remove(id);
    router.push("/");
  }

  if (paper === undefined) return <main className="pt-app pt-lens" aria-busy />;
  if (paper === null)
    return (
      <main className="pt-app pt-home">
        <div className="pt-top">
          <Link href="/" className="pt-logo">
            <i />
            Paper Trail
          </Link>
        </div>
        <p className="pt-empty" style={{ marginTop: 32 }}>
          This paper isn&apos;t on this phone any more. <Link href="/">Back to home</Link>
        </p>
      </main>
    );

  const program = scan.program;
  const parts = summarize(program);
  const n = totalControls(program);
  const kind = readHeader(program).kind;
  const isSample = paper.source.startsWith("sample:");

  return (
    <main className="pt-app pt-lens">
      <div className="pt-stage-wrap">
        <Stage
          frame={paper.frame}
          program={program}
          streaming={scanning}
          scanning={scanning}
          runKey={`${paper.id}-${run.key}`}
          initialState={run.initial}
          onState={onState}
          overlay={overlay}
          alt={`Photo of ${paper.title}`}
        >
          <div className="pt-bar">
            <Link href="/" className="pt-sq" aria-label="Back to home">
              <ArrowLeftIcon weight="bold" />
            </Link>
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
            <button
              className="pt-sq"
              aria-label={overlay ? "Show the paper without controls" : "Show the controls"}
              aria-pressed={!overlay}
              onClick={() => setOverlay(!overlay)}
            >
              {overlay ? <EyeSlashIcon weight="bold" /> : <EyeIcon weight="bold" />}
            </button>
          </div>
        </Stage>
      </div>

      <motion.section
        className="pt-sheet"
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
              <b>{readHeader(program).title || paper.title}</b>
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

        {!scanning && (
          <form
            className="pt-ask"
            onSubmit={(e) => {
              e.preventDefault();
              ask(asked);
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
            <button className="pt-btn" onClick={cancel}>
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
    </main>
  );
}
