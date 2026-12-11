// Parse every prompt example against the generated spec; fail on any error.
// Run: node scripts/check-examples.mjs   (after `npm run generate:paper`)
import { readFileSync } from "node:fs";
import { createParser } from "@openuidev/lang-core";
const spec = JSON.parse(readFileSync(new URL("../src/paper/spec.json", import.meta.url)));
let bad = 0;
for (const [i, ex] of spec.promptOptions.examples.entries()) {
  const r = createParser(spec.schema, spec.root).parse(ex);
  const problems = [...r.meta.errors.map((e) => `${e.code} ${e.statementId ?? ""} ${e.message}`), ...r.meta.unresolved.map((u) => `unresolved ${u}`), ...r.meta.orphaned.map((o) => `orphaned ${o}`)];
  if (!r.root || r.meta.incomplete) problems.push("no root / incomplete");
  console.log(`example ${i + 1}: ${problems.length ? "FAIL\n  " + problems.join("\n  ") : "ok"}`);
  bad += problems.length;
}
process.exit(bad ? 1 : 0);
