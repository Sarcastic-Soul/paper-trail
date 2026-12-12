"use client";
// One paper, still: the captured photo with its live overlay, plus the sheet.
// A paper without a program is scanned on open; a saved one is replayed with its saved state.
import { ArrowLeftIcon, EyeIcon, EyeSlashIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";

import { usePaper } from "../usePaper";
import { Sheet, Stamp } from "./Sheet";
import { Stage } from "./Stage";

const FOLD_KEY = "pt-sheet-folded";
const WIDE = "(min-width: 980px)";

/** True on a wide screen, where the sheet sits beside the paper and never folds. */
function useWide() {
  return useSyncExternalStore(
    (notify) => {
      const mq = window.matchMedia(WIDE);
      mq.addEventListener("change", notify);
      return () => mq.removeEventListener("change", notify);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}

/** The names of the $variables whose value differs between two states. */
function changedVars(prev: Record<string, unknown>, next: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const k of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    if (JSON.stringify(prev[k]) !== JSON.stringify(next[k])) out.push(k.replace(/^\$/, ""));
  }
  return out;
}

/** The starting value of each $variable, read from its `$name = value` line (what the controls show before anyone touches them). */
function startingValues(program: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const m of program.matchAll(/^\$([A-Za-z_]\w*)\s*=\s*(.+?)\s*$/gm)) {
    try {
      out[`$${m[1]}`] = JSON.parse(m[2]);
    } catch {}
  }
  return out;
}

export function Lens({ id }: { id: string }) {
  const view = usePaper(id);
  const { paper, scan, scanning, run, onState } = view;
  const [overlay, setOverlay] = useState(true);
  // Folded sheet: remembered for this browser session (a new paper opens the way you left it).
  const [folded, setFolded] = useState(() => {
    try {
      return sessionStorage.getItem(FOLD_KEY) === "1";
    } catch {
      return false;
    }
  });
  const wide = useWide();
  const isFolded = folded && !wide;
  const setFoldedKept = useCallback((v: boolean) => {
    setFolded(v);
    try {
      sessionStorage.setItem(FOLD_KEY, v ? "1" : "0");
    } catch {}
  }, []);

  // Which $variables just changed (lights up their lines in the code view for a moment).
  const lastState = useRef<{ key: string; state: Record<string, unknown> } | null>(null);
  const hotTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hot, setHot] = useState<ReadonlySet<string>>(new Set());
  const runKey = `${paper?.id}-${run.key}`;
  const onStateSeen = useCallback(
    (state: Record<string, unknown>) => {
      onState(state);
      // The first update of a run is compared with the values the program starts with.
      const before = lastState.current?.key === runKey ? lastState.current.state : { ...startingValues(scan.program), ...run.initial };
      lastState.current = { key: runKey, state };
      const changed = changedVars(before, state);
      if (!changed.length) return;
      setHot(new Set(changed));
      if (hotTimer.current) clearTimeout(hotTimer.current);
      hotTimer.current = setTimeout(() => setHot(new Set()), 1100);
    },
    [onState, runKey, scan.program, run.initial],
  );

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

  return (
    <main className={`pt-app pt-lens${isFolded ? " is-folded" : ""}`}>
      <div className="pt-stage-wrap">
        <Stage
          frame={paper.frame}
          program={scan.program}
          streaming={scanning}
          scanning={scanning}
          runKey={runKey}
          initialState={run.initial}
          onState={onStateSeen}
          overlay={overlay}
          alt={`Photo of ${paper.title}`}
        >
          <div className="pt-bar">
            <Link href="/" className="pt-sq" aria-label="Back to home">
              <ArrowLeftIcon weight="bold" />
            </Link>
            <Stamp view={view} fade />
            <button
              className="pt-pill"
              title={overlay ? "Show the plain paper, without controls" : "Show the controls again"}
              onClick={() => setOverlay(!overlay)}
            >
              {overlay ? <EyeSlashIcon weight="bold" /> : <EyeIcon weight="bold" />}
              {overlay ? "Original" : "Controls"}
            </button>
          </div>
        </Stage>
      </div>
      <Sheet view={view} collapsed={isFolded} onCollapsedChange={setFoldedKept} hotVars={hot} />
    </main>
  );
}
