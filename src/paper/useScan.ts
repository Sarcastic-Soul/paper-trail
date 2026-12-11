"use client";
// Streams /api/scan for one photo. Exposes the growing program plus timings for the UI.
import { useCallback, useEffect, useRef, useState } from "react";

const COMPONENT = /\b(Ink|Slider|Choice|Toggle|Stepper|Note|Check|Timer)\(/g;

/** Kimi: first control in ~3 s, used for live scans. Gemini: ~8 s, the most exact boxes ("careful rescan"). */
export type ScanModel = "kimi-k3.1-pro" | "gemini-4-hydrogen";

export type ScanStatus = "idle" | "scanning" | "done" | "error" | "cancelled";

export function useScan() {
  const [program, setProgram] = useState("");
  const [status, setStatus] = useState<ScanStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [times, setTimes] = useState<{ first?: number; done?: number }>({});
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const cancel = useCallback(() => {
    abort.current?.abort();
    setStatus((s) => (s === "scanning" ? "cancelled" : s));
  }, []);

  /** Resolves with the final program (without any error line), or null if cancelled/failed. */
  const scan = useCallback(async (imageUrl: string, opts: { model?: ScanModel; command?: string } = {}): Promise<string | null> => {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setProgram("");
    setError(null);
    setTimes({});
    setStatus("scanning");
    const t0 = performance.now();
    let text = "";
    let first: number | undefined;
    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ image: imageUrl, model: opts.model, command: opts.command }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) throw new Error((await res.text()) || `Scan failed (${res.status})`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done || ctrl.signal.aborted) break;
        text += dec.decode(value, { stream: true });
        if (first === undefined && COMPONENT.test(text)) {
          first = (performance.now() - t0) / 1000;
          setTimes({ first });
        }
        COMPONENT.lastIndex = 0;
        setProgram(text);
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") return null;
      text += `\n// ERROR: ${(e as Error).message}`;
    }
    if (ctrl.signal.aborted) return null;
    const errorAt = text.indexOf("// ERROR:");
    const clean = errorAt >= 0 ? text.slice(0, errorAt).trimEnd() : text;
    setProgram(clean);
    setTimes({ first, done: (performance.now() - t0) / 1000 });
    if (errorAt >= 0 || !/\broot\s*=/.test(clean)) {
      setError(errorAt >= 0 ? text.slice(errorAt + 9).trim() : "The model didn't find anything to make live on this paper.");
      setStatus("error");
      return null;
    }
    setStatus("done");
    return clean;
  }, []);

  /** Show a saved program without calling the model. */
  const replay = useCallback((saved: string) => {
    abort.current?.abort();
    setProgram(saved);
    setError(null);
    setTimes({});
    setStatus("done");
  }, []);

  const components = (program.match(COMPONENT) ?? []).length;
  return { program, status, error, times, components, scan, cancel, replay };
}
