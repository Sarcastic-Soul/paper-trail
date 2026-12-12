"use client";
// Paper Trail component library: a small kit of controls the model pins onto a photo of paper.
// Every component carries `box` = [ymin, xmin, ymax, xmax] on a 0–1000 scale of the photo.
// The stage that hosts the Renderer must set `container-type: size`; pins are placed in
// cqh/cqw (1% of the photo), because the Renderer's own wrapper has no height and
// percentages would collapse to 0.
// Visual styling lives in paper.css (class names `pk-*`); this file only does layout and logic.
import { createLibrary, defineComponent, defineFunction, reactive, useStateField } from "@openuidev/react-lang";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { z } from "zod";
import { KINDS, normalizeKind, promptOptions, type PaperKind } from "./prompt";

export { promptOptions, KINDS, normalizeKind };
export type { PaperKind };

const box = z
  .array(z.number())
  .describe("[ymin, xmin, ymax, xmax], 0–1000 of the photo's height and width, tight around the printed text");

type Box = [number, number, number, number];

// ---------- helpers ----------

const FRACTIONS: [number, string][] = [
  [0, ""],
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [1 / 2, "½"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
  [1, ""],
];

/** 2.75 -> "2¾", 0.5 -> "½", 3 -> "3": nearest quarter or third, like a printed recipe. A tiny amount shows "⅛", never "0"; below zero is 0. */
export function frac(n: number): string {
  if (!Number.isFinite(n)) return "";
  if (n <= 1e-9) return "0";
  const whole = Math.floor(n + 1e-9);
  const rest = n - whole;
  const [near, glyph] = FRACTIONS.reduce((a, b) => (Math.abs(b[0] - rest) < Math.abs(a[0] - rest) ? b : a));
  if (near === 1) return String(whole + 1);
  if (!glyph) return whole ? String(whole) : "⅛";
  return whole ? `${whole}${glyph}` : glyph;
}

/**
 * Make a model's box safe: needs 4 numbers (else null, and the pin is not drawn); 0–1 fractions become
 * 0–1000; reversed corners are swapped; everything is clamped to the photo.
 */
export function normBox(raw: unknown): Box | null {
  if (!Array.isArray(raw) || raw.length < 4) return null;
  let v = raw.slice(0, 4).map(Number);
  if (v.some((n) => !Number.isFinite(n))) return null;
  if (v.every((n) => n >= 0 && n <= 1.5)) v = v.map((n) => n * 1000);
  const clamp = (n: number) => Math.min(1000, Math.max(0, n));
  const [y1, x1, y2, x2] = v.map(clamp);
  return [Math.min(y1, y2), Math.min(x1, x2), Math.max(y1, y2), Math.max(x1, x2)];
}

/** `b` must come from normBox. */
function place(b: Box): CSSProperties {
  const [y1, x1, y2, x2] = b;
  return {
    position: "absolute",
    top: `${y1 / 10}cqh`,
    left: `${x1 / 10}cqw`,
    height: `${Math.max(y2 - y1, 8) / 10}cqh`,
    width: `${Math.max(x2 - x1, 8) / 10}cqw`,
  };
}

/** Font size that fits the box height (cqh = 1% of the stage height). `b` must come from normBox. */
function fit(b: Box, scale = 0.8): string {
  return `${(Math.max(b[2] - b[0], 8) / 10) * scale}cqh`;
}

/**
 * Ink text size: fits the box height, but shrinks (up to a quarter) when the text would run much wider
 * than the box (a box drawn too tall would otherwise give huge text that covers the words next to it).
 * ~0.55em per character for the bold sticker font; cqw = 1% of the stage width.
 */
function fitInk(b: Box, s: string): string {
  const h = fit(b);
  const byWidth = ((Math.max(b[3] - b[1], 8) / 10) * 1.2 / (Math.max(s.length, 1) * 0.55)).toFixed(3);
  // At most a quarter smaller than the height fit: translated text is often longer than the print, and must stay readable.
  return `min(${h}, max(${byWidth}cqw, ${h} * 0.75))`;
}

/** `b` must come from normBox. */
function Pin({ b, kind, children, label }: { b: Box; kind: string; children?: ReactNode; label?: string }) {
  return (
    <div className={`pk-pin pk-${kind}`} style={place(b)} aria-label={label}>
      {children}
    </div>
  );
}

// ---------- alerts (timers) ----------

let audioCtx: AudioContext | null = null;

/** Call from a touch: phones only let a page make sound after the person touched it. */
function unlockAudio() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    audioCtx ??= new AC();
    if (audioCtx.state !== "running") void audioCtx.resume().catch(() => {});
  } catch {
    /* no audio */
  }
}

// A timer restored after a reload never saw a tap on its own button, so unlock sound on the first touch anywhere.
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", unlockAudio, { capture: true, once: true });
}

function beep() {
  try {
    unlockAudio();
    const ctx = audioCtx;
    if (!ctx) return;
    const play = () => {
      const t0 = ctx.currentTime + 0.02;
      for (let i = 0; i < 3; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t = t0 + i * 0.28;
        osc.type = "sine";
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.22);
      }
    };
    if (ctx.state === "running") play();
    else void ctx.resume().then(play, () => {});
  } catch {
    /* no audio */
  }
}

function alertUser() {
  try {
    navigator.vibrate?.([250, 120, 250, 120, 250]);
  } catch {
    /* no vibration */
  }
  beep();
}

// Keep the screen on while any timer runs (Screen Wake Lock; every failure is ignored).
let awakeHolders = 0;
let awakeLock: WakeLockSentinel | null = null;
let awakePending: Promise<void> | null = null;
let awakeWatching = false;

/** One request at a time: two timers starting together must not each get a lock. */
function requestAwake() {
  if (awakeLock || awakePending || typeof navigator === "undefined" || !navigator.wakeLock) return;
  awakePending = (async () => {
    try {
      const lock = await navigator.wakeLock.request("screen");
      if (awakeHolders === 0 || awakeLock) void lock.release().catch(() => {});
      else {
        awakeLock = lock;
        lock.addEventListener("release", () => {
          if (awakeLock === lock) awakeLock = null;
        });
      }
    } catch {
      /* not allowed or not supported */
    } finally {
      awakePending = null;
    }
  })();
}

function holdAwake(): () => void {
  awakeHolders++;
  if (!awakeWatching && typeof document !== "undefined") {
    awakeWatching = true;
    // The browser drops the lock when the tab is hidden; take it again when it comes back.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && awakeHolders > 0) requestAwake();
    });
  }
  requestAwake();
  return () => {
    awakeHolders--;
    if (awakeHolders === 0 && awakeLock) {
      void awakeLock.release().catch(() => {});
      awakeLock = null;
    }
  };
}

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));

// ---------- functions ----------

const Frac = defineFunction({
  name: "Frac",
  description: "Format a kitchen amount like a printed recipe, nearest quarter or third: 2.75 -> \"2¾\", 0.5 -> \"½\", 3 -> \"3\".",
  params: z.object({ n: z.number() }),
  returns: z.string(),
  fn: ({ n }) => frac(n),
});

const Fixed = defineFunction({
  name: "Fixed",
  description: "A number with fixed decimals, for money: @Fixed(1640.1, 2) -> \"1640.10\". d defaults to 2.",
  params: z.object({ n: z.number(), d: z.number().optional() }),
  returns: z.string(),
  fn: ({ n, d }) => (Number.isFinite(n) ? n.toFixed(Math.min(6, Math.max(0, Math.round(d ?? 2)))) : ""),
});

const Num = defineFunction({
  name: "Num",
  description: "Turn a string like \"10\" (e.g. a Choice value) into a number for math.",
  params: z.object({ value: z.union([z.string(), z.number()]) }),
  returns: z.number(),
  fn: ({ value }) => Number(value) || 0,
});

// ---------- components ----------

const Ink = defineComponent({
  name: "Ink",
  description:
    "Covers printed text with new text in the same spot. text is usually an expression of $variables so it updates live.",
  props: z.object({ text: z.string(), box }),
  component: ({ props }) => {
    const b = normBox(props.box);
    if (!b) return null;
    return (
      <Pin b={b} kind="ink">
        <span style={{ fontSize: fitInk(b, text(props.text)) }}>{text(props.text)}</span>
      </Pin>
    );
  },
});

const sliderProps = z.object({
  value: reactive(z.number()),
  min: z.number(),
  max: z.number(),
  step: z.number(),
  box,
  label: z.string().optional(),
});

function SliderView({ props }: { props: z.infer<typeof sliderProps> }) {
  const field = useStateField("slider", props.value);
  const b = normBox(props.box);
  if (!b) return null;
  const v = Number(field.value ?? props.min);
  return (
    <Pin b={b} kind={(b[1] + b[3]) / 2 > 500 ? "slider pk-right" : "slider"}>
      <span style={{ fontSize: fit(b) }}>{props.label ? text(props.label) : String(v)}</span>
      <input
        type="range"
        aria-label={props.label ? text(props.label) : "value"}
        aria-valuetext={props.label ? text(props.label) : undefined}
        min={props.min}
        max={props.max}
        step={props.step || 1}
        value={v}
        onChange={(e) => field.setValue(Number(e.target.value))}
      />
    </Pin>
  );
}

const Slider = defineComponent({
  name: "Slider",
  description:
    "A slider whose label sits over the one printed number a person wants to change (servings, people, training max); a thin rail hangs just under the box. box = that number only, never a whole line. value is a $variable; label is the text drawn over the printed number, usually an expression like \"Serves \" + $servings.",
  props: sliderProps,
  component: SliderView,
});

const choiceProps = z.object({
  value: reactive(z.string()),
  options: z.array(z.string()),
  box,
  label: z.string().optional(),
});

function ChoiceView({ props }: { props: z.infer<typeof choiceProps> }) {
  const field = useStateField("choice", props.value);
  const b = normBox(props.box);
  if (!b) return null;
  const v = field.value ?? props.options[0];
  return (
    <Pin b={b} kind="choice">
      <div role="radiogroup" aria-label={props.label ?? "options"}>
        {props.label && <span className="pk-choice-label">{props.label}</span>}
        {props.options.map((o) => (
          <button key={o} role="radio" aria-checked={o === v} onClick={() => field.setValue(o)}>
            {o}
          </button>
        ))}
      </div>
    </Pin>
  );
}

const Choice = defineComponent({
  name: "Choice",
  description:
    "Pick one of a few options, drawn as a row of chips centred on box, starting at its left edge (sizes S/M/L, tip %); put box in blank space, about 30 units tall. value is a string $variable; use @Num(value) for math.",
  props: choiceProps,
  component: ChoiceView,
});

const toggleProps = z.object({ value: reactive(z.boolean()), box, label: z.string().optional() });

function ToggleView({ props }: { props: z.infer<typeof toggleProps> }) {
  const field = useStateField("toggle", props.value);
  const b = normBox(props.box);
  if (!b) return null;
  const on = Boolean(field.value);
  return (
    <Pin b={b} kind={on ? "toggle on" : "toggle"}>
      <button aria-pressed={on} aria-label={props.label ?? "select line"} onClick={() => field.setValue(!on)} />
    </Pin>
  );
}

const Toggle = defineComponent({
  name: "Toggle",
  description: "Makes a printed line tappable to select it (e.g. \"I had this\" on a bill item). value is a boolean $variable; box covers the whole line, as thin as that one line. label (optional) is the item's name, for screen readers.",
  props: toggleProps,
  component: ToggleView,
});

const stepperProps = z.object({ value: reactive(z.number()), min: z.number(), max: z.number(), box, label: z.string().optional() });

function StepperView({ props }: { props: z.infer<typeof stepperProps> }) {
  const field = useStateField("stepper", props.value);
  const b = normBox(props.box);
  if (!b) return null;
  const v = Number(field.value ?? props.min);
  const set = (n: number) => field.setValue(Math.min(props.max, Math.max(props.min, n)));
  return (
    <Pin b={b} kind="stepper">
      <button aria-label={props.label ? `Fewer ${text(props.label)}` : "less"} onClick={() => set(v - 1)}>
        −
      </button>
      <span style={{ fontSize: fit(b) }}>{v}</span>
      <button aria-label={props.label ? `More ${text(props.label)}` : "more"} onClick={() => set(v + 1)}>
        +
      </button>
    </Pin>
  );
}

const Stepper = defineComponent({
  name: "Stepper",
  description: "− / + buttons pinned on a printed quantity (price list lines) or in blank space at the end of a menu line. value is a number $variable; box covers the printed quantity. label (optional) is the item's name, for screen readers.",
  props: stepperProps,
  component: StepperView,
});

// Check and Timer keep their state in the Renderer's store (a `$`-named field with no binding), so it
// reaches the Renderer's `onStateUpdate` and is saved with the paper. `$` names are restored by
// `initialState` without firing a save, which a plain name would.
const checkProps = z.object({ label: z.string(), box });

function CheckView({ props }: { props: z.infer<typeof checkProps> }) {
  const b = normBox(props.box);
  const field = useStateField<boolean>(`$check:${b?.map(Math.round).join(",")}`, false);
  if (!b) return null;
  const done = Boolean(field.value);
  // A small, squarish box is a printed tick box: draw only the tick in it, not a second box.
  const h = b[2] - b[0];
  const w = b[3] - b[1];
  const onPrinted = h <= 50 && w <= 50 && w / Math.max(h, 1) > 0.55 && w / Math.max(h, 1) < 1.8;
  return (
    <Pin b={b} kind={`check${onPrinted ? " pk-onbox" : ""}${done ? " done" : ""}`}>
      <button aria-pressed={done} aria-label={`Done: ${props.label}`} onClick={() => field.setValue(!done)} />
    </Pin>
  );
}

const Check = defineComponent({
  name: "Check",
  description:
    "A tick box for a step or exercise. If the paper prints a tick box, box covers exactly that printed box; otherwise box covers the first words of the printed line.",
  props: checkProps,
  component: CheckView,
});

const timerProps = z.object({ minutes: z.number(), box, label: z.string().optional() });

function TimerView({ props }: { props: z.infer<typeof timerProps> }) {
  const b = normBox(props.box);
  // The end time (ms since 1970, 0 = not started) is what is saved, so a running timer survives reopening.
  const field = useStateField<number>(`$timer:${b?.map(Math.round).join(",")}`, 0);
  const end = Number(field.value) || 0;
  const [now, setNow] = useState(() => Date.now());
  // True when it ran out while this paper was open (then it rings); a timer that was already over on reopening just shows "Done".
  const [rang, setRang] = useState(false);
  const running = end > now;

  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= end) {
        clearInterval(id);
        setRang(true);
        alertUser();
      }
    }, 250);
    return () => clearInterval(id);
  }, [running, end]);

  useEffect(() => (running ? holdAwake() : undefined), [running]);

  if (!b) return null;
  const total = Math.max(1, Math.round(props.minutes * 60));
  const over = end > 0 && !running;
  const secs = running ? Math.ceil((end - now) / 1000) : total;
  // Over: "0:00", the same width as the countdown so it never spills onto the print; the ringing style and the label say it's done.
  const clock = over ? "0:00" : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  const said = over ? (rang ? "Time's up" : "Done") : clock;
  const onTap = () => {
    if (end > 0) {
      // Running or over: stop and reset.
      setRang(false);
      field.setValue(0);
    } else {
      unlockAudio();
      const t = Date.now();
      setNow(t);
      field.setValue(t + total * 1000);
    }
  };
  return (
    <Pin b={b} kind={end === 0 ? "timer" : running ? "timer running" : rang ? "timer ringing" : "timer done"}>
      <button style={{ fontSize: fit(b, 0.7) }} aria-label={`${props.label ?? "Timer"} ${said}`} onClick={onTap}>
        {clock}
      </button>
    </Pin>
  );
}

const Timer = defineComponent({
  name: "Timer",
  description: "A tap-to-start countdown pinned on a printed duration (\"55 minutes\", \"Rest 90 s\"). box covers just the duration words. minutes may be a fraction (1.5).",
  props: timerProps,
  component: TimerView,
});

const Note = defineComponent({
  name: "Note",
  description: "A short computed note written in blank space next to the number it explains (e.g. \"₹412 each\", \"Your share ₹380\"). Never on top of printed text. text is usually an expression.",
  props: z.object({ text: z.string(), box }),
  component: ({ props }) => {
    const b = normBox(props.box);
    if (!b) return null;
    return (
      <Pin b={b} kind="note">
        <span>{text(props.text)}</span>
      </Pin>
    );
  },
});

// ---------- layout: keep movable pins off each other ----------

type Rect = { l: number; t: number; r: number; b: number };

/** What a pin actually draws (its box itself is often invisible), in px relative to the layer. */
function drawnRects(pin: HTMLElement, layer: DOMRect): Rect[] {
  const out: Rect[] = [];
  for (const el of pin.querySelectorAll("span, button, input")) {
    const { left, right, ...rest } = el.getBoundingClientRect();
    let { top, bottom } = rest;
    if (right - left < 1 || bottom - top < 1) continue;
    if (el instanceof HTMLInputElement && bottom - top > 12) {
      // The slider's tap area is taller than its rail; only the rail counts.
      const mid = (top + bottom) / 2;
      top = mid - 6;
      bottom = mid + 6;
    }
    out.push({ l: left - layer.left, t: top - layer.top, r: right - layer.left, b: bottom - layer.top });
  }
  return out;
}

const hits = (a: Rect, b: Rect) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1;

// Who yields first when two pins overlap: the last in this list moves; the others keep their spot.
// Ink, Toggle, Check, Timer and Stepper never move (they have to cover the printed text).
const MOVABLE = ["choice", "slider", "note"] as const;
const MAX_SHIFT = { choice: 0.06, slider: 0.06, note: 0.12 }; // of the layer height

export function separatePins(layer: HTMLElement) {
  const pins = [...layer.querySelectorAll<HTMLElement>(".pk-pin")];
  for (const p of pins) if (p.style.translate) p.style.translate = "";
  const box = layer.getBoundingClientRect();
  const H = box.height;
  if (H < 50) return;
  const taken: Rect[] = [];
  const movable: { el: HTMLElement; kind: (typeof MOVABLE)[number]; rects: Rect[] }[] = [];
  for (const el of pins) {
    const rects = drawnRects(el, box);
    const kind = MOVABLE.find((k) => el.classList.contains(`pk-${k}`));
    if (kind) movable.push({ el, kind, rects });
    // A Toggle is see-through until tapped and spans whole bill lines: counting it would leave a Note nowhere to go.
    else if (!el.classList.contains("pk-toggle")) taken.push(...rects);
  }
  movable.sort((a, c) => MOVABLE.indexOf(a.kind) - MOVABLE.indexOf(c.kind));
  const STEP = 3;
  for (const m of movable) {
    const clear = (d: number) =>
      m.rects.every((r) => {
        const s = { l: r.l, t: r.t + d, r: r.r, b: r.b + d };
        return s.t >= 0 && s.b <= H && !taken.some((o) => hits(s, o));
      });
    let dy = 0;
    if (!clear(0)) {
      const max = H * MAX_SHIFT[m.kind];
      for (let d = STEP; d <= max; d += STEP) {
        const found = [d, -d].find(clear);
        if (found !== undefined) {
          dy = found;
          break;
        }
      }
    }
    if (dy) m.el.style.translate = `0 ${dy}px`;
    for (const r of m.rects) taken.push({ l: r.l, t: r.t + dy, r: r.r, b: r.b + dy });
  }
  markTightPins(layer); // after the moves, so a moved chip is judged where it ended up
}

const TAP = 44; // finger-sized hit area, px

/**
 * Every Check, Timer and Choice button gets an invisible 44px tap area (paper.css, `::after`). When another
 * button sits so close that this area would reach it, tapping that button's middle would hit this one instead,
 * so this pin loses its extra area (`data-tight`) and is only as big as it looks.
 */
function markTightPins(layer: HTMLElement) {
  const pins = [...layer.querySelectorAll<HTMLElement>(".pk-check, .pk-timer, .pk-choice")];
  for (const p of pins) p.removeAttribute("data-tight");
  const items = pins.flatMap((pin) =>
    [...pin.querySelectorAll("button")].map((el) => ({ pin, r: el.getBoundingClientRect() })),
  );
  const steppers = [...layer.querySelectorAll<HTMLElement>(".pk-stepper button")].map((el) => el.getBoundingClientRect());
  for (const a of items) {
    const cx = (a.r.left + a.r.right) / 2;
    const cy = (a.r.top + a.r.bottom) / 2;
    const w = Math.max(a.r.width, TAP);
    const h = Math.max(a.r.height, TAP);
    const wide = { left: cx - w / 2, right: cx + w / 2, top: cy - h / 2, bottom: cy + h / 2 };
    const reach = (o: DOMRect) =>
      Math.min(wide.right, o.right) - Math.max(wide.left, o.left) > 0.5 && Math.min(wide.bottom, o.bottom) - Math.max(wide.top, o.top) > 0.5;
    const near = items.some((o) => o.pin !== a.pin && reach(o.r)) || steppers.some(reach);
    if (near) a.pin.setAttribute("data-tight", "");
  }
}

/** Runs after every render, and when the layer is resized or its content changes. */
function useSeparatedPins(ref: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    if (ref.current) separatePins(ref.current);
  });
  useEffect(() => {
    const layer = ref.current;
    if (!layer) return;
    let raf = 0;
    const later = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => separatePins(layer));
    };
    const ro = new ResizeObserver(later);
    ro.observe(layer);
    const mo = new MutationObserver(later);
    mo.observe(layer, { childList: true, characterData: true, subtree: true });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
    };
  }, [ref]);
}

function PaperView({ kind, children }: { kind: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useSeparatedPins(ref);
  return (
    <div className="pk-layer" data-kind={normalizeKind(kind)} ref={ref}>
      {children}
    </div>
  );
}

const Paper = defineComponent({
  name: "Paper",
  description:
    "Root. kind says what the paper is: one of recipe, bill, pattern, workout, price-list, menu, other (anything else counts as other). title is its short name as printed (e.g. \"Holiday Relish\", \"Table 12\"). children are every pinned control, top of the page first.",
  props: z.object({
    kind: z.string().describe("recipe | bill | pattern | workout | price-list | menu | other"),
    title: z.string(),
    children: z.array(z.union([Slider.ref, Choice.ref, Toggle.ref, Stepper.ref, Ink.ref, Note.ref, Check.ref, Timer.ref])),
  }),
  component: ({ props, renderNode }) => <PaperView kind={props.kind}>{renderNode(props.children)}</PaperView>,
});

export const library = createLibrary({
  id: "paper-trail",
  root: "Paper",
  components: [Paper, Slider, Choice, Toggle, Stepper, Ink, Note, Check, Timer],
  functions: [Frac, Fixed, Num],
});
