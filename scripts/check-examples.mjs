// Parse every prompt example against the generated spec; fail on any error.
// Also checks that each example uses a known kind, that no Note or Slider box sits on another box
// or on the chips a Choice draws on its box (the prompt tells the model to keep them apart, so the
// examples must too), that no Timer box sits on a Check box, and that money uses @Fixed, not @Round(x, 2).
// Run: node scripts/check-examples.mjs   (after `npm run generate:paper`)
import { readFileSync } from "node:fs";
import { createParser } from "@openuidev/lang-core";
const spec = JSON.parse(readFileSync(new URL("../src/paper/spec.json", import.meta.url)));
const KINDS = ["recipe", "bill", "pattern", "workout", "price-list", "menu", "other"];
let bad = 0;
for (const [i, ex] of spec.promptOptions.examples.entries()) {
  const r = createParser(spec.schema, spec.root).parse(ex);
  const problems = [...r.meta.errors.map((e) => `${e.code} ${e.statementId ?? ""} ${e.message}`), ...r.meta.unresolved.map((u) => `unresolved ${u}`), ...r.meta.orphaned.map((o) => `orphaned ${o}`)];
  if (!r.root || r.meta.incomplete) problems.push("no root / incomplete");

  const kind = ex.match(/Paper\(\s*"([^"]*)"/)?.[1];
  if (!KINDS.includes(kind)) problems.push(`unknown kind "${kind}"`);

  const boxes = [];
  for (const line of ex.split("\n")) {
    const name = line.match(/^(\w+) = (Ink|Slider|Choice|Toggle|Stepper|Check|Timer|Note)\(/);
    const m = [...line.matchAll(/\[(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\]/g)].pop();
    if (name && m) boxes.push({ id: name[1], comp: name[2], b: m.slice(1).map(Number) });
  }
  // A Choice draws its chips centred on its box (about 50 units tall, ~350 wide); a Note or Slider must stay clear of them too.
  for (const c of [...boxes]) if (c.comp === "Choice") { const mid = (c.b[0] + c.b[2]) / 2; boxes.push({ id: `${c.id} chips`, comp: "chips", b: [mid - 27, c.b[1], mid + 27, Math.max(c.b[3], c.b[1] + 350)] }); }
  if (/@Round\([^\n]*, 2\)/.test(ex)) problems.push("money with @Round(x, 2): use @Fixed(x, 2)");
  const hit = (a, c) => Math.min(a[2], c[2]) > Math.max(a[0], c[0]) && Math.min(a[3], c[3]) > Math.max(a[1], c[1]);
  for (const a of boxes) {
    if (a.comp !== "Note" && a.comp !== "Slider" && a.comp !== "Timer") continue;
    for (const c of boxes) {
      if (c === a || !hit(a.b, c.b)) continue;
      if (a.comp === "Timer" && c.comp !== "Check" && c.comp !== "Timer") continue;
      problems.push(`${a.comp} ${a.id} overlaps ${c.comp} ${c.id}`);
    }
  }
  console.log(`example ${i + 1}: ${problems.length ? "FAIL\n  " + problems.join("\n  ") : "ok"}`);
  bad += problems.length;
}
process.exit(bad ? 1 : 0);
