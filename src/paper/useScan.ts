"use client";
// Streams /api/scan for one photo. Exposes the growing program plus timings for the UI.
import { useCallback, useEffect, useRef, useState } from "react";

/** The server's "which model is answering" line; the last one wins (it changes on a fallback). */
const MODEL_LINE = /^\/\/ MODEL: ([\w.-]+)\n?/gm;
const withoutModelLines = (text: string) => text.replace(MODEL_LINE, "");
const answeringModel = (text: string) => [...text.matchAll(MODEL_LINE)].at(-1)?.[1];

const COMPONENT = /\b(Ink|Slider|Choice|Toggle|Stepper|Note|Check|Timer)\(/g;

/** Gemini: ~8 s, the most exact boxes, used for every scan. Kimi: ~5 s, more slips ("quick scan"). */
export type ScanModel = "kimi-k3.1-pro" | "gemini-4-hydrogen";

export type ScanStatus = "idle" | "scanning" | "done" | "error" | "cancelled";

export const NOTHING_FOUND = "Nothing on this paper to make live. Try a closer, flatter photo.";
/** An error after this many components still counts as a usable scan (with a soft warning). */
const PARTIAL_MIN = 3;

export function useScan() {
  const [program, setProgram] = useState("");
  const [status, setStatus] = useState<ScanStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  /** True when the stream broke part way but enough of the paper was already made to keep. */
  const [partial, setPartial] = useState(false);
  const [times, setTimes] = useState<{ first?: number; done?: number }>({});
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const cancel = useCallback(() => {
    abort.current?.abort();
    setStatus((s) => (s === "scanning" ? "cancelled" : s));
  }, []);

  /**
   * Resolves with the final program (without any error line) and the model that actually answered
   * (after a fallback it differs from the one asked for), or null if cancelled/failed.
   */
  const scan = useCallback(async (imageUrl: string, opts: { model?: ScanModel; command?: string } = {}): Promise<{ program: string; model?: string } | null> => {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setProgram("");
    setError(null);
    setPartial(false);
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
        setProgram(withoutModelLines(text));
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") return null;
      text += `\n// ERROR: ${(e as Error).message}`;
    }
    if (ctrl.signal.aborted) return null;
    const errorAt = text.indexOf("// ERROR:");
    const clean = withoutModelLines(errorAt >= 0 ? text.slice(0, errorAt).trimEnd() : text);
    setProgram(clean);
    setTimes({ first, done: (performance.now() - t0) / 1000 });
    const found = (clean.match(COMPONENT) ?? []).length;
    const hasRoot = /\broot\s*=/.test(clean);
    if (errorAt >= 0) {
      if (hasRoot && found >= PARTIAL_MIN) {
        // The stream broke late: keep what was made and say so in one small line.
        setPartial(true);
      } else {
        setError(text.slice(errorAt + 9).trim() || "The scan stopped part way.");
        setStatus("error");
        return null;
      }
    } else if (!hasRoot || found === 0) {
      setError(NOTHING_FOUND);
      setStatus("error");
      return null;
    }
    setStatus("done");
    return { program: clean, model: answeringModel(text) ?? opts.model };
  }, []);

  /** Show a saved program without calling the model. */
  const replay = useCallback((saved: string) => {
    abort.current?.abort();
    setProgram(saved);
    setError(null);
    setPartial(false);
    setTimes({});
    setStatus("done");
  }, []);

  const components = (program.match(COMPONENT) ?? []).length;
  return { program, status, error, partial, times, components, scan, cancel, replay };
}
