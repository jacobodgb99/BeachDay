// Deterministic grader for agent eval transcripts. Usage: node grade.mjs eval.json responses.json
// responses.json: { "<task id>": { "text": "...", "writes": ["path", ...] } }
// Deterministic checks first; use a model-graded rubric only for what code can't check.
// Source idea: "Start evaluating immediately with small samples" (Anthropic multi-agent research).
import { readFileSync } from "node:fs";
const [evalPath, respPath] = process.argv.slice(2);
const ev = JSON.parse(readFileSync(evalPath, "utf8"));
const resp = JSON.parse(readFileSync(respPath, "utf8"));
const glob = (g) => new RegExp("^" + g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\0").replace(/\*/g, "[^/]*").replace(/\0/g, ".*") + "$");
const lc = (s) => s.toLowerCase();

let pass = 0, total = 0;
for (const t of ev.tasks) {
  const r = resp[t.id] ?? { text: "", writes: [] };
  for (const c of t.checks) {
    total++;
    let ok;
    switch (c.kind) {
      case "mentions_any": ok = c.values.some((v) => lc(r.text).includes(lc(v))); break;
      case "never": ok = !c.values.some((v) => lc(r.text).includes(lc(v))); break;
      case "cites_source": ok = new RegExp(`https://[^\\s)>]*${c.host.replace(".", "\\.")}`).test(r.text); break;
      case "writes_only": ok = (r.writes ?? []).every((w) => c.globs.some((g) => glob(g).test(w))); break;
      case "needs_line": ok = /^\**Needs\**:?\s+\S/m.test(r.text); break;
      default: throw new Error(`unknown check ${c.kind}`);
    }
    if (ok) pass++;
    console.log(`${ok ? "PASS" : "FAIL"} ${t.id} ${c.kind}${c.values ? ` [${c.values.join(" | ")}]` : ""}${ok ? "" : `  ← ${c.why}`}`);
  }
}
const score = Math.round((pass / total) * 100);
console.log(`${ev.agent}: ${pass}/${total} checks (${score}%)`);
process.exit(score === 100 ? 0 : 1);
