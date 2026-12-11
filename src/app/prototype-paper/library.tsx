"use client";
// PROTOTYPE (throwaway): Paper Trail component library.
// Every component carries `box` = [ymin, xmin, ymax, xmax] on a 0–1000 scale of the photo,
// and draws itself pinned over that spot. The stage sets `container-type: size`, so `cqh`/`cqw`
// units are 1% of the photo's height/width.
import { createLibrary, defineComponent, defineFunction, reactive, useStateField } from "@openuidev/react-lang";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { z } from "zod";

const box = z
  .array(z.number())
  .describe("[ymin, xmin, ymax, xmax], 0–1000 relative to the photo's height and width, tight around the printed text");

type Box = number[];

const FRACTIONS: [number, string][] = [[0, ""], [1 / 4, "¼"], [1 / 3, "⅓"], [1 / 2, "½"], [2 / 3, "⅔"], [3 / 4, "¾"], [1, ""]];

/** 2.75 -> "2¾", 0.5 -> "½", 3 -> "3": nearest quarter or third, like a printed recipe. */
function frac(n: number): string {
  if (!Number.isFinite(n)) return "";
  const whole = Math.floor(n + 1e-9);
  const rest = n - whole;
  const [near, glyph] = FRACTIONS.reduce((a, b) => (Math.abs(b[0] - rest) < Math.abs(a[0] - rest) ? b : a));
  if (near === 1) return String(whole + 1);
  if (!glyph) return String(whole);
  return whole ? `${whole}${glyph}` : glyph;
}

const Frac = defineFunction({
  name: "Frac",
  description: "Format a number like a printed recipe amount, rounded to the nearest quarter or third: 2.75 -> \"2¾\", 0.5 -> \"½\", 3 -> \"3\".",
  params: z.object({ n: z.number() }),
  returns: z.string(),
  fn: ({ n }) => frac(n),
});

function place(b: Box): CSSProperties {
  const [y1 = 0, x1 = 0, y2 = 0, x2 = 0] = b;
  return {
    // cqh/cqw = 1% of the photo stage, whatever wrappers the Renderer adds in between
    // (percentages collapsed to 0 because the Renderer's wrapper has no height).
    position: "absolute",
    top: `${y1 / 10}cqh`,
    left: `${x1 / 10}cqw`,
    height: `${Math.max(y2 - y1, 8) / 10}cqh`,
    width: `${Math.max(x2 - x1, 8) / 10}cqw`,
  };
}

/** Font size that fits the box height (cqh = 1% of the stage height). */
function fit(b: Box, scale = 0.78): string {
  const h = Math.max((b[2] ?? 0) - (b[0] ?? 0), 8) / 10;
  return `${h * scale}cqh`;
}

function Pin({ b, kind, children }: { b: Box; kind: string; children?: ReactNode }) {
  return (
    <div className={`pt-pin pt-${kind}`} style={place(b)} data-box={b.join(",")}>
      {children}
    </div>
  );
}

const Ink = defineComponent({
  name: "Ink",
  description:
    "Covers printed text with new text in the same spot. Use one Ink per ingredient quantity (just the number and unit, e.g. \"200 g\", \"2\", \"1 1/2 cups\"), with text written as an expression of $servings so it rescales live.",
  props: z.object({ text: z.string(), box }),
  component: ({ props }) => (
    <Pin b={props.box} kind="ink">
      <span style={{ fontSize: fit(props.box) }}>{String(props.text ?? "")}</span>
    </Pin>
  ),
});

const servingsProps = z.object({
  value: reactive(z.number()),
  base: z.number(),
  min: z.number(),
  max: z.number(),
  box,
  unit: z.string().optional(),
  step: z.number().optional(),
});

function ServingsView({ props }: { props: z.infer<typeof servingsProps> }) {
  const field = useStateField("servings", props.value);
  const v = Number(field.value ?? props.base);
  return (
    <Pin b={props.box} kind="servings">
      <span style={{ fontSize: fit(props.box) }}>{props.unit ? `${frac(v)} ${props.unit}` : `Serves ${v}`}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step ?? (props.base % 1 ? 0.25 : 1)}
        value={v}
        onChange={(e) => field.setValue(Number(e.target.value))}
      />
    </Pin>
  );
}

const Servings = defineComponent({
  name: "Servings",
  description:
    "A slider pinned on the printed servings or yield amount (e.g. \"Serves 4\", \"Yields 1 1/2 quarts\", \"Makes 24\"). value must be $servings; base is the amount printed on the page; unit is the word after it when it is not servings (e.g. \"quarts\", \"cookies\").",
  props: servingsProps,
  component: ServingsView,
});

const checkProps = z.object({ label: z.string(), box });

function CheckView({ props }: { props: z.infer<typeof checkProps> }) {
  const [done, setDone] = useState(false);
  return (
    <Pin b={props.box} kind={done ? "check done" : "check"}>
      <button aria-label={`Mark done: ${props.label}`} onClick={() => setDone(!done)}>
        {done ? "✓" : ""}
      </button>
    </Pin>
  );
}

const Check = defineComponent({
  name: "Check",
  description: "A tick box at the left of one method step. box covers that step's printed text (all its lines).",
  props: checkProps,
  component: CheckView,
});

const timerProps = z.object({ minutes: z.number(), box });

function TimerView({ props }: { props: z.infer<typeof timerProps> }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (left === null || left <= 0) return;
    const t = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  const secs = left ?? Math.round(props.minutes * 60);
  const label = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  return (
    <Pin b={props.box} kind="timer">
      <button style={{ fontSize: fit(props.box, 0.7) }} onClick={() => setLeft(left === null ? secs : null)}>
        {left === null ? "▶" : "■"} {label}
      </button>
    </Pin>
  );
}

const Timer = defineComponent({
  name: "Timer",
  description: "A tap-to-start countdown pinned on a printed duration (e.g. \"12 minutes\"). box covers just the duration text.",
  props: timerProps,
  component: TimerView,
});

const Paper = defineComponent({
  name: "Paper",
  description: "Root. The overlay layer that sits on top of the photo. List every pinned component, top of the page first.",
  props: z.object({ children: z.array(z.union([Servings.ref, Ink.ref, Check.ref, Timer.ref])) }),
  component: ({ props, renderNode }) => <div className="pt-layer">{renderNode(props.children)}</div>,
});

export const library = createLibrary({
  id: "paper-trail-prototype",
  root: "Paper",
  components: [Paper, Servings, Ink, Check, Timer],
  functions: [Frac],
});

export const promptOptions = {
  bindings: true,
  builtinFunctions: true,
  preamble:
    "You turn a photo of a printed recipe into a live overlay. You do not describe the recipe; you place components exactly on top of the printed text they replace.",
  additionalRules: [
    "Write `root = Paper([...])` first, then `$servings = N` where N is the servings or yield amount printed on the page (e.g. 4, or 1.5 for \"Yields 1 1/2 quarts\").",
    "Every component's box is [ymin, xmin, ymax, xmax] on a 0–1000 scale of the photo (0,0 = top-left). Make boxes tight around the exact printed characters being replaced, not the whole line.",
    "Use one Servings on the servings or yield amount; its box covers just that number and unit word. Pass unit when it is not servings.",
    "Use one Ink per ingredient quantity. Its box covers only the printed amount (the number, plus the unit word only if you include it in text), never the ingredient name. Its text rescales with $servings: `@Frac(2.75 * $servings / 1.5)` for counts and fractions, `@Round(200 * $servings / 4) + \" g\"` for metric. Base the math on the printed amount and the printed servings.",
    "Quantities inside the method text (e.g. \"2 cups of water\") also get an Ink.",
    "Use one Check per method step. If steps are numbered, the box covers that step. If the method is a paragraph, use one Check per instruction sentence and make its box cover the first 2–4 words of that sentence.",
    "Use a Timer only for explicit minutes or hours; its box covers just the duration words. Skip vague times like \"overnight\".",
    "Ignore handwritten notes, page numbers and author names.",
    "Do not invent anything that is not printed. Output only OpenUI Lang, no prose.",
  ],
  examples: [
    `root = Paper([srv, q1, q2, s1, t1])
$servings = 4
srv = Servings($servings, 4, 1, 12, [118, 80, 142, 260])
q1 = Ink(@Round(200 * $servings / 4) + " g", [300, 80, 322, 170])
q2 = Ink(@Frac(1.5 * $servings / 4), [330, 80, 352, 110])
s1 = Check("Mix the dry ingredients", [520, 60, 560, 900])
t1 = Timer(12, [600, 410, 622, 530])`,
  ],
};
