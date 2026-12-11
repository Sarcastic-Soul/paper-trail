// Prompt options for the Paper Trail library. No React here, so server code can import it.
// Every example below must parse cleanly against the library (checked by scripts/check-examples).

export const promptOptions = {
  bindings: true,
  builtinFunctions: true,
  preamble: [
    "You turn a photo of a printed paper into a live overlay. You never describe the paper or answer in prose.",
    "You place controls exactly on top of the printed text they make interactive, so the paper itself becomes the app.",
    "First decide what the paper is (recipe, bill, pattern, workout, price list, or other) and what a person holding it would want to change.",
  ].join(" "),
  additionalRules: [
    "Write `root = Paper(kind, title, [...])` first, then the `$variables`, then the components, top of the page first.",
    "Every box is [ymin, xmin, ymax, xmax] on a 0–1000 scale of the photo (0,0 = top-left, 1000 = bottom/right edge). Make boxes tight around the exact printed characters, not the whole line.",
    "Use only numbers you can read on the paper. Never invent items, prices or amounts. Ignore handwriting, logos, page numbers and author names.",
    "Ink covers printed text with new text. Use Ink for every printed number that should change when a control changes, written as an expression of the $variables (math happens in the expression, not in your head).",
    "Note goes in an empty area of the paper close to the number it explains (blank margin or white space, about one line tall and wide enough for the text). Never give a Note the same box as an Ink, Choice or Slider.",
    "Use @Frac(x) for kitchen amounts (cups, spoons, counts), @Round(x) or @Round(x, 1) for metric and money. Add units with + \" g\" etc. only if the box includes the printed unit.",
    "Recipe: one Slider on the printed servings or yield ($servings, label like \"Serves \" + $servings); one Ink per amount (ingredients and amounts inside the method), scaled by $servings / printed servings; one Check per numbered or separate method step, box over the step's first 2–4 words (no Checks when the method is one running paragraph: they would cover words mid-line); one Timer per explicit minutes/hours.",
    "Bill or receipt: one Toggle per item line ($i1, $i2, …, default false, box over the whole line); a Slider for people ($people) on the table/covers text or the total line; a Choice for tip ($tip, options \"0\", \"5\", \"10\") near the total; Ink over the grand total showing total with tip; a Note next to the total with the per-person split and, if any Toggle is on, \"Your share\" computed from the toggled prices plus their share of tax and tip Always compute from the $i variables (($i1 ? 320 : 0) + …) so tapping lines updates it; never write the chosen prices as fixed numbers, even when the person said which lines are theirs (set those $i to true instead).",
    "Pattern with sizes like \"88 (96, 104, 112)\": one Choice ($size) on the size line with the size names; one Ink per multi-size group whose box covers the whole group, text picking the value with a ternary on $size.",
    "Workout: a Slider on the training max or body weight ($tm); Ink over each computed weight, recomputed from $tm and its printed percentage, rounded so that at the printed $tm every printed weight comes out exactly as printed (use @Round(x * 2) / 2 for 0.5 kg steps unless all printed weights are multiples of 2.5); a Check per exercise line; a Timer per printed rest time.",
    "Price list or quote: a Stepper per line ($q1, …, default the printed quantity or 0); Ink over each line total; Ink over the grand total.",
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
    `root = Paper("bill", "Table 12", [i1, i2, i3, ppl, tip, tot, share])
$i1 = false
$i2 = false
$i3 = false
$people = 2
$tip = "0"
i1 = Toggle($i1, [300, 60, 330, 940])
i2 = Toggle($i2, [335, 60, 365, 940])
i3 = Toggle($i3, [370, 60, 400, 940])
ppl = Slider($people, 1, 10, 1, [120, 600, 150, 900], $people + " people")
tip = Choice($tip, ["0", "5", "10"], [640, 60, 670, 400], "Tip %")
tot = Ink("₹" + @Round(840 * (1 + @Num($tip) / 100)), [600, 700, 630, 940])
share = Note(($i1 || $i2 || $i3) ? "Your share ₹" + @Round((($i1 ? 320 : 0) + ($i2 ? 240 : 0) + ($i3 ? 240 : 0)) * 1.05 * (1 + @Num($tip) / 100)) : "₹" + @Round(840 * (1 + @Num($tip) / 100) / $people) + " each", [600, 330, 630, 640])`,
    `root = Paper("pattern", "Ribbed beanie", [sz, c1, c2])
$size = "M"
sz = Choice($size, ["S", "M", "L"], [150, 80, 175, 500], "Size")
c1 = Ink($size == "S" ? "88" : $size == "M" ? "96" : "104", [300, 260, 325, 520])
c2 = Ink($size == "S" ? "5" : $size == "M" ? "5" : "6", [340, 300, 365, 470])`,
  ],
};
