"use client";
// Paper Trail component library: a small kit of controls the model pins onto a photo of paper.
// Every component carries `box` = [ymin, xmin, ymax, xmax] on a 0–1000 scale of the photo.
// The stage that hosts the Renderer must set `container-type: size`; pins are placed in
// cqh/cqw (1% of the photo), because the Renderer's own wrapper has no height and
// percentages would collapse to 0.
// Visual styling lives in paper.css (class names `pk-*`); this file only does layout and logic.
import { createLibrary, defineComponent, defineFunction, reactive, useStateField } from "@openuidev/react-lang";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { z } from "zod";
import { promptOptions } from "./prompt";

export { promptOptions };

const box = z
  .array(z.number())
  .describe("[ymin, xmin, ymax, xmax], 0–1000 of the photo's height and width, tight around the printed text");

type Box = number[];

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

/** 2.75 -> "2¾", 0.5 -> "½", 3 -> "3": nearest quarter or third, like a printed recipe. */
export function frac(n: number): string {
  if (!Number.isFinite(n)) return "";
  const whole = Math.floor(n + 1e-9);
  const rest = n - whole;
  const [near, glyph] = FRACTIONS.reduce((a, b) => (Math.abs(b[0] - rest) < Math.abs(a[0] - rest) ? b : a));
  if (near === 1) return String(whole + 1);
  if (!glyph) return String(whole);
  return whole ? `${whole}${glyph}` : glyph;
}

function place(b: Box): CSSProperties {
  const [y1 = 0, x1 = 0, y2 = 0, x2 = 0] = b;
  return {
    position: "absolute",
    top: `${y1 / 10}cqh`,
    left: `${x1 / 10}cqw`,
    height: `${Math.max(y2 - y1, 8) / 10}cqh`,
    width: `${Math.max(x2 - x1, 8) / 10}cqw`,
  };
}

/** Font size that fits the box height (cqh = 1% of the stage height). */
function fit(b: Box, scale = 0.8): string {
  return `${(Math.max((b[2] ?? 0) - (b[0] ?? 0), 8) / 10) * scale}cqh`;
}

function Pin({ b, kind, children, label }: { b: Box; kind: string; children?: ReactNode; label?: string }) {
  return (
    <div className={`pk-pin pk-${kind}`} style={place(b)} aria-label={label}>
      {children}
    </div>
  );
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
  component: ({ props }) => (
    <Pin b={props.box} kind="ink">
      <span style={{ fontSize: fit(props.box) }}>{text(props.text)}</span>
    </Pin>
  ),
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
  const v = Number(field.value ?? props.min);
  return (
    <Pin b={props.box} kind={((props.box[1] ?? 0) + (props.box[3] ?? 0)) / 2 > 500 ? "slider pk-right" : "slider"}>
      <span style={{ fontSize: fit(props.box) }}>{props.label ? text(props.label) : String(v)}</span>
      <input
        type="range"
        aria-label={props.label ? text(props.label) : "value"}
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
    "A slider pinned on a printed number a person wants to change (servings, people, training max). value is a $variable; label is the text drawn over the printed number, usually an expression like \"Serves \" + $servings.",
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
  const v = field.value ?? props.options[0];
  return (
    <Pin b={props.box} kind="choice">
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
    "Pick one of a few options, drawn as chips just under box (sizes S/M/L, tip %). value is a string $variable; use @Num(value) for math.",
  props: choiceProps,
  component: ChoiceView,
});

const toggleProps = z.object({ value: reactive(z.boolean()), box, label: z.string().optional() });

function ToggleView({ props }: { props: z.infer<typeof toggleProps> }) {
  const field = useStateField("toggle", props.value);
  const on = Boolean(field.value);
  return (
    <Pin b={props.box} kind={on ? "toggle on" : "toggle"}>
      <button aria-pressed={on} aria-label={props.label ?? "select line"} onClick={() => field.setValue(!on)} />
    </Pin>
  );
}

const Toggle = defineComponent({
  name: "Toggle",
  description: "Makes a printed line tappable to select it (e.g. \"I had this\" on a bill item). value is a boolean $variable; box covers the whole line.",
  props: toggleProps,
  component: ToggleView,
});

const stepperProps = z.object({ value: reactive(z.number()), min: z.number(), max: z.number(), box });

function StepperView({ props }: { props: z.infer<typeof stepperProps> }) {
  const field = useStateField("stepper", props.value);
  const v = Number(field.value ?? props.min);
  const set = (n: number) => field.setValue(Math.min(props.max, Math.max(props.min, n)));
  return (
    <Pin b={props.box} kind="stepper">
      <button aria-label="less" onClick={() => set(v - 1)}>
        −
      </button>
      <span style={{ fontSize: fit(props.box) }}>{v}</span>
      <button aria-label="more" onClick={() => set(v + 1)}>
        +
      </button>
    </Pin>
  );
}

const Stepper = defineComponent({
  name: "Stepper",
  description: "− / + buttons pinned on a printed quantity (price list lines). value is a number $variable; box covers the printed quantity.",
  props: stepperProps,
  component: StepperView,
});

const checkProps = z.object({ label: z.string(), box });

function CheckView({ props }: { props: z.infer<typeof checkProps> }) {
  const [done, setDone] = useState(false);
  return (
    <Pin b={props.box} kind={done ? "check done" : "check"}>
      <button aria-pressed={done} aria-label={`Done: ${props.label}`} onClick={() => setDone(!done)} />
    </Pin>
  );
}

const Check = defineComponent({
  name: "Check",
  description: "A tick box at the left of a step or exercise line. box covers the start of that printed line.",
  props: checkProps,
  component: CheckView,
});

const timerProps = z.object({ minutes: z.number(), box, label: z.string().optional() });

function TimerView({ props }: { props: z.infer<typeof timerProps> }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (left === null || left <= 0) return;
    const t = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  const secs = left ?? Math.round(props.minutes * 60);
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  return (
    <Pin b={props.box} kind={left === null ? "timer" : left === 0 ? "timer ringing" : "timer running"}>
      <button
        style={{ fontSize: fit(props.box, 0.7) }}
        aria-label={`${props.label ?? "Timer"} ${clock}`}
        onClick={() => setLeft(left === null ? secs : null)}
      >
        {clock}
      </button>
    </Pin>
  );
}

const Timer = defineComponent({
  name: "Timer",
  description: "A tap-to-start countdown pinned on a printed duration (\"55 minutes\", \"Rest 90 s\"). box covers just the duration words.",
  props: timerProps,
  component: TimerView,
});

const Note = defineComponent({
  name: "Note",
  description: "A short computed note written in the margin next to box (e.g. \"₹412 each\", \"Your share ₹380\"). text is usually an expression.",
  props: z.object({ text: z.string(), box }),
  component: ({ props }) => (
    <Pin b={props.box} kind="note">
      <span>{text(props.text)}</span>
    </Pin>
  ),
});

const KINDS = ["recipe", "bill", "pattern", "workout", "price-list", "other"] as const;
export type PaperKind = (typeof KINDS)[number];

const Paper = defineComponent({
  name: "Paper",
  description:
    "Root. kind says what the paper is; title is its short name as printed (e.g. \"Holiday Relish\", \"Table 12\"). children are every pinned control, top of the page first.",
  props: z.object({
    kind: z.enum(KINDS),
    title: z.string(),
    children: z.array(z.union([Slider.ref, Choice.ref, Toggle.ref, Stepper.ref, Ink.ref, Note.ref, Check.ref, Timer.ref])),
  }),
  component: ({ props, renderNode }) => (
    <div className="pk-layer" data-kind={props.kind}>
      {renderNode(props.children)}
    </div>
  ),
});

export const library = createLibrary({
  id: "paper-trail",
  root: "Paper",
  components: [Paper, Slider, Choice, Toggle, Stepper, Ink, Note, Check, Timer],
  functions: [Frac, Num],
});
