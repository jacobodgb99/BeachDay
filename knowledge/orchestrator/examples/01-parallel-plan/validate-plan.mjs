// Validates an orchestrator plan against the team: owners exist, every write is inside the
// owner's paths (from CLAUDE.md's table), deps form a DAG, and no two tasks in the same
// parallel wave write the same file. Prints the waves to launch together. Exit 1 on errors.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const planPath = process.argv[2] ?? join(import.meta.dirname, "plan.json");
let root = import.meta.dirname;
while (!existsSync(join(root, "CLAUDE.md")) && root !== "/") root = join(root, "..");
const plan = JSON.parse(readFileSync(planPath, "utf8"));
const agents = new Set(readdirSync(join(root, ".claude/agents")).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)));

// Ownership globs from the CLAUDE.md team table: | `agent` | … | `path`, `path` |
const owns = new Map();
for (const line of readFileSync(join(root, "CLAUDE.md"), "utf8").split("\n")) {
  const m = line.match(/^\| `([\w-]+)` \|.*\|([^|]*)\|\s*$/);
  if (m) owns.set(m[1], [...m[2].matchAll(/`([^`]+)`/g)].map((x) => x[1]));
}
const toRe = (g) => new RegExp("^" + g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*") + "$");
const ownerOf = (path) => {
  let best = null;
  for (const [agent, globs] of owns) for (const g of globs) if (toRe(g).test(path)) {
    const spec = g.replace(/\*/g, "").length; // most specific glob wins (tokens.css beats src/ui/**)
    if (!best || spec > best.spec) best = { agent, spec };
  }
  return best?.agent ?? null;
};

const errors = [];
const byId = new Map(plan.tasks.map((t) => [t.id, t]));
for (const t of plan.tasks) {
  if (!agents.has(t.owner)) errors.push(`${t.id}: owner "${t.owner}" is not an agent in .claude/agents/`);
  if (!t.done?.length) errors.push(`${t.id}: no Definition-of-Done checks`);
  for (const d of t.deps) if (!byId.has(d)) errors.push(`${t.id}: unknown dep ${d}`);
  for (const w of t.writes) {
    const o = ownerOf(w);
    if (o !== t.owner) errors.push(`${t.id}: ${t.owner} would write ${w}, owned by ${o ?? "nobody"} — split the task or ask the owner`);
  }
}
// Waves = longest-path levels in the DAG (Kahn). Tasks in one wave can run in parallel.
const level = new Map(); const visiting = new Set();
const lv = (id) => {
  if (level.has(id)) return level.get(id);
  if (visiting.has(id)) { if (!errors.includes(`cycle through ${id}`)) errors.push(`cycle through ${id}`); return 0; }
  visiting.add(id);
  const l = Math.max(0, ...byId.get(id).deps.filter((d) => byId.has(d)).map((d) => lv(d) + 1));
  visiting.delete(id); level.set(id, l); return l;
};
plan.tasks.forEach((t) => lv(t.id));
const waves = [];
for (const t of plan.tasks) (waves[level.get(t.id)] ??= []).push(t);
waves.forEach((w, i) => {
  const seen = new Map();
  for (const t of w) for (const p of t.writes) {
    if (seen.has(p)) errors.push(`wave ${i + 1}: ${seen.get(p)} and ${t.id} both write ${p}`);
    seen.set(p, t.id);
  }
});
waves.forEach((w, i) => console.log(`Wave ${i + 1} (${w.length === 1 ? "single" : "parallel, one message"}): ${w.map((t) => `${t.id} ${t.owner}`).join(" | ")}`));
console.log(errors.length ? errors.map((e) => `ERROR ${e}`).join("\n") : `OK ${plan.tasks.length} tasks, ${waves.length} waves`);
process.exit(errors.length ? 1 : 0);
