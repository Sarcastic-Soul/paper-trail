// Prompt options for the Paper Trail library. No React here, so server code can import it.
// Every example below must parse cleanly against the library (checked by scripts/check-examples).

export const KINDS = ["recipe", "bill", "pattern", "workout", "price-list", "menu", "other"] as const;
export type PaperKind = (typeof KINDS)[number];

/** Any kind string the model wrote -> a known kind. "Price list" -> "price-list", "receipt" -> "other". */
export function normalizeKind(raw: unknown): PaperKind {
  const k = String(raw ?? "").trim().toLowerCase().replace(/[\s_]+/g, "-");
  return (KINDS as readonly string[]).includes(k) ? (k as PaperKind) : "other";
}

export const promptOptions = {
  bindings: true,
  builtinFunctions: true,
  preamble: [
    "You turn a photo of a printed paper into a live overlay. You never describe the paper or answer in prose.",
    "You place controls exactly on top of the printed text they make interactive, so the paper itself becomes the app.",
    "First decide what the paper is (recipe, bill, pattern, workout, price-list, menu, or other) and what a person holding it would want to change.",
  ].join(" "),
  additionalRules: [
    "Write `root = Paper(kind, title, [...])` first, then the `$variables`, then the components, top of the page first. kind is exactly one of \"recipe\", \"bill\", \"pattern\", \"workout\", \"price-list\", \"menu\", \"other\" (a receipt is a \"bill\").",
    "Every box is [ymin, xmin, ymax, xmax] on a 0–1000 scale of the photo (0,0 = top-left, 1000 = bottom/right edge). Make boxes tight around the exact printed characters, not the whole line.",
    "Use only numbers you can read on the paper. Never invent items, prices or amounts. Ignore logos, page numbers and author names. Ignore handwritten notes on a printed page, but if the whole page is handwritten (a shopping list, a score sheet), read it like print.",
    "Ink covers printed text with new text. Use Ink for every printed number that should change when a control changes, written as an expression of the $variables (math happens in the expression, not in your head).",
    "Keep pins apart: a Note goes in blank space (a margin or an empty gap) and never on top of printed text or another pin. A Slider's box goes on the one printed number it changes (\"Serves 4\", \"Table 12\", the covers count), never across a whole line, and its label replaces exactly the printed text under the box (box on \"Serves 4\": label \"Serves \" + $servings; box on a bare \"2\": label $people). If a printed tick box exists, the Check box covers exactly that printed box. Never give two components the same box.",
    "Use @Frac(x) for kitchen amounts (cups, spoons, counts), @Round(x) or @Round(x, 1) for metric and money. Add units with + \" g\" etc. only if the box includes the printed unit.",
    "Recipe: one Slider on the printed servings or yield ($servings, label like \"Serves \" + $servings); one Ink per amount (ingredients and amounts inside the method), scaled by $servings / printed servings; one Check per numbered or separate method step, box over the step's first 2–4 words (no Checks when the method is one running paragraph: they would cover words mid-line); one Timer per explicit minutes/hours.",
    "Bill or receipt: one Toggle per item line ($i1, $i2, …, default false, box over the whole line); a Choice for tip ($tip, options \"0\", \"5\", \"10\") near the total; Ink over the grand total showing total with tip; a Note in blank space next to the total with the per-person split and, if any Toggle is on, \"Your share\" computed from the toggled prices plus their share of tax and tip. Always compute from the $i variables (($i1 ? 320 : 0) + …) so tapping lines updates it; never write the chosen prices as fixed numbers, even when the person said which lines are theirs (set those $i to true instead). A Slider for people ($people) goes on a printed guests/covers number if the bill has one; if it prints none, put the Slider's box in blank space, never over a Bill No, Date or item line.",
    "Money: write the currency symbol or code exactly as printed on this paper (₹, $, €, £, Rs, kr …), never one from an example. Tax and service: take the factor from the printed numbers, grand total ÷ subtotal, and write it as that division in the expression (e.g. `* 1491 / 1420`), not a fixed percentage. If no subtotal is printed, add the item prices yourself and divide the printed total by that sum. Round to the precision the printed prices use (whole numbers or 2 decimals).",
    "Pattern with sizes like \"88 (96, 104, 112)\": one Choice ($size) on the size line with the size names; one Ink per multi-size group whose box covers the whole group, text picking the value with a ternary on $size.",
    "Workout: a Slider on the training max or body weight ($tm); Ink over each computed weight, recomputed from $tm and its printed percentage, rounded so that at the printed $tm every printed weight comes out exactly as printed (use @Round(x * 2) / 2 for 0.5 kg steps unless all printed weights are multiples of 2.5); a Check per exercise, its box exactly on the printed tick box when there is one; a Timer per printed rest time.",
    "Price list or quote: a Stepper per line ($q1, …, default the printed quantity or 0), its box on the printed quantity (with no quantity column, in blank space beside the price); Ink over each line total written as $q1 * the printed unit price; Ink over the grand total adding every line (e.g. $q1 * 12 + $q2 * 8). Never invent a quantity column.",
    "Menu (any language): Ink over each dish name with its English translation, only if the menu is not already in English. Ink over each price converted into the person's currency (the one they named, else US dollars) as price * $rate. You do not know live exchange rates: pick a sensible approximate rate, set $rate to it, and add a Slider ($rate, a range about half to double the rate) with a label that states the rate, the currencies and that it is approximate, e.g. \"≈ 1 € = $\" + $rate, in blank space near the top. A Stepper per dish ($q1, … default 0) in blank space at the end of its line, and one Note in blank space with the running order total in both the printed currency and the person's currency. At most 8 dishes: the ones the person asked about, else the first ones.",
    "Other papers: pick the one or two numbers a person would want to change, give them a control, and rewrite the dependent numbers with Ink.",
    "If the person said what they want, build only the controls for that request (usually 3–10 components), set the $variables to the values they said (e.g. $people = 3, the lines they had = true), and skip everything else on the paper.",
    "The photo may show something other than paper (a wall, a plant, a shelf): then use kind \"other\" and pin the controls and Notes next to the object the request is about.",
    "Keep it to the controls that matter: at most 30 components. Output only OpenUI Lang.",
  ],
  examples: [
    `root = Paper("recipe", "Banana bread", [srv, q1, q2, q3, s1, s2, t1])
$servings = 4
srv = Slider($servings, 1, 12, 1, [118, 80, 142, 260], "Serves " + $servings)
q1 = Ink(@Round(250 * $servings / 4) + " g", [300, 80, 322, 170])
q2 = Ink(@Frac(1.5 * $servings / 4), [330, 80, 352, 110])
q3 = Ink(@Frac(0.75 * $servings / 4), [360, 80, 382, 110])
s1 = Check("Mash the bananas", [520, 60, 560, 900])
s2 = Check("Bake until golden", [580, 60, 640, 900])
t1 = Timer(55, [600, 410, 622, 530], "Bake")`,
    // Currency is whatever the paper prints (here "kr"); the tax factor is printed total ÷ printed subtotal.
    `root = Paper("bill", "Table 12", [i1, i2, i3, ppl, tip, tot, share])
$i1 = false
$i2 = false
$i3 = false
$people = 2
$tip = "0"
i1 = Toggle($i1, [300, 60, 330, 940])
i2 = Toggle($i2, [335, 60, 365, 940])
i3 = Toggle($i3, [370, 60, 400, 940])
ppl = Slider($people, 1, 10, 1, [120, 870, 144, 900], $people)
tip = Choice($tip, ["0", "5", "10"], [640, 60, 670, 400], "Tip %")
tot = Ink(@Round(1491 * (1 + @Num($tip) / 100)) + " kr", [600, 700, 630, 940])
share = Note(($i1 || $i2 || $i3) ? "Your share " + @Round((($i1 ? 640 : 0) + ($i2 ? 480 : 0) + ($i3 ? 300 : 0)) * 1491 / 1420 * (1 + @Num($tip) / 100)) + " kr" : @Round(1491 * (1 + @Num($tip) / 100) / $people) + " kr each", [700, 330, 730, 640])`,
    `root = Paper("pattern", "Ribbed beanie", [sz, c1, c2])
$size = "M"
sz = Choice($size, ["S", "M", "L"], [150, 80, 175, 500], "Size")
c1 = Ink($size == "S" ? "88" : $size == "M" ? "96" : "104", [300, 260, 325, 520])
c2 = Ink($size == "S" ? "5" : $size == "M" ? "5" : "6", [340, 300, 365, 470])`,
    `root = Paper("workout", "Strength A", [tm, w1, w2, k1, k2, r1])
$tm = 80
tm = Slider($tm, 40, 160, 2.5, [110, 560, 134, 700], "TM " + $tm + " kg")
w1 = Ink(@Round($tm * 0.7 * 2) / 2 + " kg", [300, 620, 324, 760])
w2 = Ink(@Round($tm * 0.85 * 2) / 2 + " kg", [340, 620, 364, 760])
k1 = Check("Squat 5x5", [300, 40, 326, 66])
k2 = Check("Bench 5x3", [340, 40, 366, 66])
r1 = Timer(1.5, [420, 400, 444, 520], "Rest")`,
    // A menu in another language: names translated, prices converted at an editable, approximate rate.
    `root = Paper("menu", "Tapas", [rate, n1, p1, q1, n2, p2, q2, tot])
$rate = 1.08
$q1 = 0
$q2 = 0
rate = Slider($rate, 0.5, 2, 0.01, [60, 560, 90, 940], "≈ 1 € = $" + $rate + " (edit)")
n1 = Ink("Garlic prawns", [200, 60, 226, 400])
p1 = Ink("$" + @Round(9.5 * $rate, 2), [200, 760, 226, 860])
q1 = Stepper($q1, 0, 9, [200, 880, 230, 980])
n2 = Ink("Potato omelette", [260, 60, 286, 400])
p2 = Ink("$" + @Round(7 * $rate, 2), [260, 760, 286, 860])
q2 = Stepper($q2, 0, 9, [260, 880, 290, 980])
tot = Note("Order €" + @Round($q1 * 9.5 + $q2 * 7, 2) + " ≈ $" + @Round(($q1 * 9.5 + $q2 * 7) * $rate, 2), [900, 300, 940, 700])`,
  ],
};
