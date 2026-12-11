"use client";
// PROTOTYPE (throwaway): Paper Trail engine test bench (now uses the real library and /api/scan).
// Question: does a vision model place OpenUI components on the right printed text,
// and does the in-place rewrite (drag "Serves", quantities change on the paper) feel right?
// Run: npm run dev, then open /prototype-paper (phone on the same Wi-Fi: http://<laptop-ip>:3000/prototype-paper).
// URL options: ?sample=0 loads a sample, &auto=1 runs it, &model=<id>, &boxes=1 outlines every box.
import { Renderer, type OpenUIError } from "@openuidev/react-lang";
import { useEffect, useRef, useState } from "react";
import { library } from "@/paper/library";
import "@/paper/paper.css";

const MODELS = [
  ["gemini-4-hydrogen", "Gemini 4 Hydrogen (free)"],
  ["gemini-4-neon", "Gemini 4 Neon (free)"],
] as const;

const SAMPLES = [
  ["/samples/holiday-relish.jpg", "Relish (photo)"],
  ["/samples/recipe-card.png", "Recipe card"],
  ["/samples/restaurant-bill.png", "Bill"],
  ["/samples/knitting-pattern.png", "Knitting"],
  ["/samples/workout-sheet.png", "Workout"],
] as const;

/** Bake EXIF rotation into pixels and cap size, so the model and the screen see the same image. */
async function normalize(blob: Blob): Promise<{ url: string; w: number; h: number }> {
  const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
  const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  return { url: canvas.toDataURL("image/jpeg", 0.88), w, h };
}

export default function PaperPrototype() {
  const [img, setImg] = useState<{ url: string; w: number; h: number } | null>(null);
  const [model, setModel] = useState<string>(MODELS[0][0]);
  const [code, setCode] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [showBoxes, setShowBoxes] = useState(false);
  const [showOverlay, setShowOverlay] = useState(true);
  const [errors, setErrors] = useState<OpenUIError[]>([]);
  const [state, setState] = useState<Record<string, unknown>>({});
  const [times, setTimes] = useState<{ first?: number; done?: number }>({});
  const [runId, setRunId] = useState(0);
  const abort = useRef<AbortController | null>(null);

  async function load(blob: Blob) {
    const next = await normalize(blob);
    setImg(next);
    setCode("");
    setTimes({});
    setErrors([]);
    return next;
  }

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const m = q.get("model");
    const sample = SAMPLES[Number(q.get("sample"))];
    (async () => {
      await Promise.resolve(); // apply URL options after mount, not synchronously in the effect
      if (m && MODELS.some(([id]) => id === m)) setModel(m);
      if (q.get("boxes") === "1") setShowBoxes(true);
      if (!sample) return;
      const loaded = await load(await (await fetch(sample[0])).blob());
      if (q.get("auto") === "1") run(loaded, m ?? undefined);
    })();
    // Runs once on mount; run/load are stable enough for a prototype.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run(image = img, modelId = model) {
    if (!image) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setCode("");
    setErrors([]);
    setState({});
    setTimes({});
    setRunId((n) => n + 1);
    setStreaming(true);
    const t0 = performance.now();
    let text = "";
    let first: number | undefined;
    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ image: image.url, model: modelId }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) throw new Error(await res.text());
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done || ctrl.signal.aborted) break;
        text += dec.decode(value, { stream: true });
        if (first === undefined && /(Ink|Slider|Choice|Toggle|Stepper|Note|Check|Timer)\(/.test(text)) {
          first = (performance.now() - t0) / 1000;
          setTimes({ first });
        }
        setCode(text);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setCode(text + `\n// ERROR: ${(e as Error).message}`);
    }
    // A newer run replaced this one (e.g. React dev mode runs the auto-start twice): leave its state alone.
    if (ctrl.signal.aborted) return;
    setTimes({ first, done: (performance.now() - t0) / 1000 });
    setStreaming(false);
  }

  const count = (name: string) => (code.match(new RegExp(`\\b${name}\\(`, "g")) ?? []).length;

  return (
    <main className="pt-page">
      <style>{CSS}</style>
      <section className="pt-controls">
        <h1>Paper Trail · prototype</h1>
        <label className="pt-file">
          📷 Take / choose photo
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => e.target.files?.[0] && load(e.target.files[0])}
          />
        </label>
        {SAMPLES.map(([src, label]) => (
          <button key={src} onClick={async () => load(await (await fetch(src)).blob())}>
            {label}
          </button>
        ))}
        <select value={model} onChange={(e) => setModel(e.target.value)}>
          {MODELS.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <button className="pt-go" disabled={!img || streaming} onClick={() => run()}>
          {streaming ? "Reading the paper…" : "Make it live"}
        </button>
        <label>
          <input type="checkbox" checked={showBoxes} onChange={(e) => setShowBoxes(e.target.checked)} /> show boxes
        </label>
        <label>
          <input type="checkbox" checked={showOverlay} onChange={(e) => setShowOverlay(e.target.checked)} /> overlay on
        </label>
      </section>

      <section className="pt-main">
        <div
          className={`pt-stage${showBoxes ? " pk-show-boxes" : ""}`}
          style={img ? { aspectRatio: `${img.w} / ${img.h}` } : undefined}
        >
          {img ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img.url} alt="paper" />
              {showOverlay && code && (
                <Renderer
                  key={runId}
                  response={code}
                  library={library}
                  isStreaming={streaming}
                  onError={setErrors}
                  onStateUpdate={setState}
                />
              )}
            </>
          ) : (
            <p className="pt-empty">Pick a sample or take a photo of a printed recipe.</p>
          )}
        </div>

        <aside className="pt-debug">
          <div>
            first component: <b>{times.first?.toFixed(1) ?? "–"} s</b> · done: <b>{times.done?.toFixed(1) ?? "–"} s</b>
          </div>
          <div>
            {["Slider", "Choice", "Toggle", "Stepper", "Ink", "Note", "Check", "Timer"].map((c) => `${c} ${count(c)}`).join(" · ")}
          </div>
          <div>state: {JSON.stringify(state)}</div>
          {errors.length > 0 && (
            <div className="pt-errors">
              {errors.map((e, i) => (
                <div key={i}>
                  {e.code} {e.statementId ?? ""}: {e.message}
                </div>
              ))}
            </div>
          )}
          <pre>{code || "OpenUI Lang streams here"}</pre>
        </aside>
      </section>
    </main>
  );
}

const CSS = `
.pt-page { font-family: system-ui, sans-serif; padding: 12px; color: #1d1d1b; background: #f2efe8; min-height: 100vh; }
.pt-page h1 { font-size: 16px; margin: 0 12px 0 0; }
.pt-controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px; }
.pt-controls button, .pt-controls select, .pt-file { font: inherit; font-size: 14px; padding: 6px 10px; border: 1px solid #b9b3a5; border-radius: 6px; background: #fff; cursor: pointer; }
.pt-file input { display: none; }
.pt-go { background: #1d1d1b !important; color: #fff; border-color: #1d1d1b !important; }
.pt-go:disabled { opacity: .5; }
.pt-main { display: grid; grid-template-columns: minmax(0, 1fr) 380px; gap: 12px; align-items: start; }
@media (max-width: 900px) { .pt-main { grid-template-columns: 1fr; } }
.pt-stage { position: relative; width: 100%; max-width: 820px; container-type: size; background: #ddd8cc; border-radius: 4px; overflow: hidden; }
.pt-stage:not([style]) { aspect-ratio: 3 / 4; container-type: normal; }
.pt-stage img { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.pt-empty { padding: 40px; color: #6b6558; }
.pt-layer { position: absolute; top: 0; left: 0; width: 100cqw; height: 100cqh; }
.pt-pin { display: flex; align-items: center; animation: pt-grow .35s ease-out both; }
@keyframes pt-grow { from { opacity: 0; transform: scale(.85); } to { opacity: 1; transform: none; } }
.show-boxes .pt-pin { outline: 2px dashed #e0218a; outline-offset: 1px; }
.pt-ink { justify-content: flex-start; }
.pt-ink span { background: #fbf8f0; box-shadow: 0 0 2px 3px #fbf8f0; color: #b3261e; font-weight: 700; line-height: 1; white-space: nowrap; padding: 0 1px; }
.pt-servings { flex-direction: column; align-items: flex-start; overflow: visible; }
.pt-servings span { background: #fbf8f0; box-shadow: 0 0 2px 3px #fbf8f0; color: #b3261e; font-weight: 700; line-height: 1; white-space: nowrap; }
.pt-servings input { width: max(100%, 180px); margin-top: 4px; accent-color: #b3261e; }
.pt-check button { width: 2.6cqh; height: 2.6cqh; min-width: 18px; min-height: 18px; margin-left: -3.2cqh; border: 2px solid #b3261e; border-radius: 50%; background: #fff; color: #b3261e; font-weight: 700; cursor: pointer; font-size: 1.8cqh; padding: 0; }
.pt-check.done { background: rgba(251, 248, 240, .55); }
.pt-check.done::after { content: ""; position: absolute; left: 0; right: 0; top: 50%; border-top: 2px solid #b3261e; }
.pt-timer button { background: #b3261e; color: #fff; border: 0; border-radius: 99px; padding: 0 .5em; font-weight: 700; white-space: nowrap; cursor: pointer; line-height: 1.2; }
.pt-debug { font-size: 12px; display: flex; flex-direction: column; gap: 6px; }
.pt-debug pre { background: #1d1d1b; color: #e8e4da; padding: 10px; border-radius: 6px; white-space: pre-wrap; word-break: break-word; max-height: 70vh; overflow: auto; margin: 0; }
.pt-errors { color: #b3261e; }
`;
