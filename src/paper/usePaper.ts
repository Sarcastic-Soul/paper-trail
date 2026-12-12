"use client";
// Everything about one saved paper: load it, scan it (or replay its saved program), keep the control
// values saved, answer follow-up requests, fall back to a sample's saved result. Used by the still view
// (Lens) and the live camera view.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { frameFromUrl } from "./image";
import { SAMPLES } from "./samples";
import { papers, readHeader, type SavedPaper } from "./store";
import { useScan, type ScanModel } from "./useScan";

/** Joins follow-up requests in SavedPaper.command. */
export const THEN = " — then: ";
/** The joined command stays under this many characters; the oldest requests are dropped first. */
const MAX_COMMAND = 480;

/** Add a request to the earlier ones, keeping only the most recent so the whole stays short. */
export function joinCommands(previous: string | undefined, next: string): string {
  const parts = [...(previous ? previous.split(THEN) : []), next.slice(0, MAX_COMMAND)];
  while (parts.length > 1 && parts.join(THEN).length > MAX_COMMAND) parts.shift();
  return parts.join(THEN);
}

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

export function usePaper(id: string) {
  const router = useRouter();
  const scan = useScan();
  const [paper, setPaper] = useState<SavedPaper | null | undefined>(undefined);
  const [run, setRun] = useState({ key: 0, initial: {} as Record<string, unknown> });
  /** True when a live scan failed and the sample's saved result was shown instead. */
  const [fellBack, setFellBack] = useState(false);
  const paperRef = useRef<SavedPaper | null>(null);
  const triedSaved = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Control values waiting for the debounce; null when nothing is waiting. */
  const pendingState = useRef<Record<string, unknown> | null>(null);
  /** Set once the paper is deleted, so a late control change can't save it back. */
  const removed = useRef(false);

  const scanning = scan.status === "scanning";
  const elapsed = useElapsed(scanning);
  const { scan: startScan, replay, cancel } = scan;

  /** Drop control values that were about to be saved (a reset, a new scan or a delete makes them stale). */
  const cancelSave = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    pendingState.current = null;
  }, []);

  /** Save the waiting control values now (the screen is closing, or the page is being hidden). */
  const flushSave = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const state = pendingState.current;
    pendingState.current = null;
    const p = paperRef.current;
    if (!state || !p?.program || removed.current) return;
    const next = { ...p, state, updatedAt: Date.now() };
    paperRef.current = next;
    void papers.put(next).catch(() => {});
  }, []);

  const keep = useCallback((p: SavedPaper) => {
    paperRef.current = p;
    setPaper(p);
  }, []);

  const runScan = useCallback(
    async (p: SavedPaper, model: ScanModel = "gemini-4-hydrogen") => {
      cancelSave();
      triedSaved.current = false;
      setFellBack(false);
      setRun((r) => ({ key: r.key + 1, initial: {} }));
      const t0 = performance.now();
      const result = await startScan(p.frame.url, { model, command: p.command });
      if (!result) return;
      const { program } = result;
      const next: SavedPaper = {
        ...p,
        ...readHeader(program),
        program,
        state: {},
        model: result.model ?? model,
        partial: result.partial || undefined,
        seconds: (performance.now() - t0) / 1000,
        updatedAt: Date.now(),
      };
      // If saving fails the result still shows (the store keeps it in memory for this session).
      await papers.put(next).catch(() => {});
      keep(next);
    },
    [startScan, keep, cancelSave],
  );

  /** Show the sample's saved result. `fallback` is true when a live scan had just failed. Returns false if it can't. */
  const loadSaved = useCallback(
    async (fallback = false) => {
      const p = paperRef.current;
      const sample = SAMPLES.find((s) => `sample:${s.id}` === p?.source);
      if (!p || !sample) return false;
      try {
        // Saved programs were made from the same padded frame a live scan uses, so their boxes line up.
        const [frame, program] = await Promise.all([frameFromUrl(sample.image), fetch(sample.program).then((r) => (r.ok ? r.text() : Promise.reject(new Error("missing"))))]);
        const next: SavedPaper = { ...p, ...readHeader(program), frame, program, state: {}, model: "saved", seconds: undefined, partial: undefined, updatedAt: Date.now() };
        await papers.put(next).catch(() => {});
        keep(next);
        setFellBack(fallback);
        setRun((r) => ({ key: r.key + 1, initial: {} }));
        replay(program);
        return true;
      } catch {
        return false;
      }
    },
    [keep, replay],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      let p: SavedPaper | undefined;
      try {
        p = await papers.get(id);
      } catch {
        p = undefined; // can't read the saved papers: show "not on this phone" instead of a blank page
      }
      if (!alive) return;
      removed.current = false;
      paperRef.current = p ?? null;
      setPaper(p ?? null);
      if (!p) return;
      if (p.program) {
        setRun((r) => ({ key: r.key + 1, initial: p.state }));
        replay(p.program, p.partial);
      } else if (p.source.startsWith("sample:")) {
        // Samples open from their saved result: free, instant, and the same layout every time.
        const ok = await loadSaved();
        if (!ok && alive) void runScan(p);
      } else {
        void runScan(p);
      }
    })();
    return () => {
      alive = false;
      cancel();
    };
  }, [id, replay, cancel, runScan, loadSaved]);

  // Save control values (servings, ticked lines…) shortly after they change.
  const onState = useCallback(
    (state: Record<string, unknown>) => {
      if (removed.current) return;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      pendingState.current = state;
      saveTimer.current = setTimeout(flushSave, 400);
    },
    [flushSave],
  );
  // Leaving the paper (Back, closing the tab, switching apps) must not lose a change made in the last 400 ms.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flushSave();
    };
    window.addEventListener("pagehide", flushSave);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flushSave);
      document.removeEventListener("visibilitychange", onHide);
      flushSave();
    };
  }, [id, flushSave]);

  /** Ask for something about this paper: the same photo is scanned again with the request. */
  const ask = useCallback(
    (command: string) => {
      const p = paperRef.current;
      const c = command.trim();
      if (!p || !c) return;
      // Follow-ups build on what was asked before ("…I had the paneer" + "we're 4 now").
      const next = { ...p, command: joinCommands(p.command, c) };
      keep(next);
      void runScan(next);
    },
    [keep, runScan],
  );

  // A sample whose live scan can't run (no network, no key, rate limit) falls back to its saved result,
  // so the demo never dead-ends.
  useEffect(() => {
    if (scan.status !== "error" || triedSaved.current || !paperRef.current?.source.startsWith("sample:")) return;
    triedSaved.current = true;
    void loadSaved(true);
  }, [scan.status, loadSaved]);

  const reset = useCallback(() => {
    const p = paperRef.current;
    if (!p) return;
    cancelSave();
    const next = { ...p, state: {}, updatedAt: Date.now() };
    keep(next);
    void papers.put(next).catch(() => {});
    setRun((r) => ({ key: r.key + 1, initial: {} }));
  }, [keep, cancelSave]);

  const remove = useCallback(async () => {
    removed.current = true;
    cancelSave();
    await papers.remove(id);
    router.push("/");
  }, [id, router, cancelSave]);

  return { paper, scan, run, scanning, elapsed, fellBack, onState, ask, loadSaved, reset, remove, runScan };
}

export type PaperView = ReturnType<typeof usePaper>;
