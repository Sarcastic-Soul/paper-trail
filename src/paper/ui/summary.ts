import { normalizeKind } from "../prompt";

// Plain-words summary of a program for the sheet header: "Recipe · 9 numbers · 8 steps".
const KIND_LABEL: Record<string, string> = {
  recipe: "Recipe", bill: "Bill", pattern: "Pattern", workout: "Workout", "price-list": "Price list", menu: "Menu", other: "Paper", unknown: "Paper",
};
export const kindLabel = (kind: string) => KIND_LABEL[normalizeKind(kind)] ?? "Paper";

const count = (program: string, names: string[]) =>
  names.reduce((n, name) => n + (program.match(new RegExp(`\\b${name}\\(`, "g"))?.length ?? 0), 0);

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Up to two parts, biggest first. */
export function summarize(program: string): string[] {
  const parts: [number, string][] = [
    [count(program, ["Ink"]), "number"],
    [count(program, ["Check"]), "step"],
    [count(program, ["Toggle"]), "line"],
    [count(program, ["Timer"]), "timer"],
    [count(program, ["Slider", "Choice", "Stepper"]), "control"],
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
