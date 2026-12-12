import { normBox } from "../library";
import { normalizeKind } from "../prompt";

// Plain-words summary of a program for the sheet header: "Recipe · 9 numbers · 8 steps".
const KIND_LABEL: Record<string, string> = {
  recipe: "Recipe", bill: "Bill", pattern: "Pattern", workout: "Workout", "price-list": "Price list", menu: "Menu", other: "Paper", unknown: "Paper",
};
export const kindLabel = (kind: string) => KIND_LABEL[normalizeKind(kind)] ?? "Paper";

const STATEMENT = /^\s*\w+\s*=\s*(\w+)\(/;
const NUMBER_LIST = /\[([^[\]]*)\]/g;

/** The box of one statement: the last `[a, b, c, d]` list made only of numbers (Choice options are strings). */
function boxOf(line: string): unknown[] | null {
  let found: unknown[] | null = null;
  for (const m of line.matchAll(NUMBER_LIST)) {
    const items = m[1].split(",").map((t) => t.trim());
    if (items.length >= 4 && items.every((t) => t !== "" && Number.isFinite(Number(t)))) found = items.map(Number);
  }
  return found;
}

/**
 * How many pins of these components will actually draw: the name must be a known component and its box
 * must parse (the page drops a pin with a bad box), so the stamp never promises more than is shown.
 */
const count = (program: string, names: string[]) => {
  let n = 0;
  for (const line of program.split("\n")) {
    const name = line.match(STATEMENT)?.[1];
    if (name && names.includes(name) && normBox(boxOf(line))) n++;
  }
  return n;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Up to two parts, biggest first. */
export function summarize(program: string): string[] {
  const parts: [number, string][] = [
    [count(program, ["Ink"]), "number"],
    [count(program, ["Check"]), "step"],
    [count(program, ["Toggle"]), "item"],
    [count(program, ["Timer"]), "timer"],
    [count(program, ["Slider", "Choice", "Stepper"]), "setting"],
    [count(program, ["Note"]), "note"],
  ];
  return parts.filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]).slice(0, 2).map(([n, w]) => plural(n, w));
}

export const totalControls = (program: string) =>
  count(program, ["Ink", "Slider", "Choice", "Toggle", "Stepper", "Note", "Check", "Timer"]);

export const MODEL_LABEL: Record<string, string> = { "kimi-k3.1-pro": "Kimi K3.1 Pro", "gemini-4-hydrogen": "Gemini 4 Hydrogen" };

export function ago(ts: number): string {
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const days = Math.round((now.getTime() - ts) / 86_400_000);
  return days < 7 ? d.toLocaleDateString([], { weekday: "short" }) : d.toLocaleDateString([], { day: "numeric", month: "short" });
}
