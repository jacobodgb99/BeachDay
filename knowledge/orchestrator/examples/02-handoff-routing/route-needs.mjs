// Turns expert reports into the orchestrator's next actions. Every handoff goes through here
// (experts can't call each other). Rules:
//  - "Needs: none" → task closes.
//  - Needs to a real agent → a routed brief (objective + why + source task).
//  - Needs to "project-lead"/"user" → a question for the lead. Approvals are never routed to an agent.
//  - Unknown target, or no Needs line at all → error (the report is incomplete).
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, basename } from "node:path";

let root = import.meta.dirname;
while (!existsSync(join(root, "CLAUDE.md")) && root !== "/") root = join(root, "..");
const agents = new Set(readdirSync(join(root, ".claude/agents")).map((f) => f.replace(/\.md$/, "")));
const dir = process.argv[2] ?? join(import.meta.dirname, "reports");
const LEAD = new Set(["project-lead", "lead", "user", "human"]);
const APPROVAL = /\b(approve|merge|accept (the )?decision|release go)\b/i;

const actions = [], errors = [];
for (const f of readdirSync(dir).filter((n) => n.endsWith(".md")).sort()) {
  const text = readFileSync(join(dir, f), "utf8");
  const from = basename(f, ".md");
  // Accepts `Needs: …` and the agents' bold form `**Needs**: …` / `**Needs** …`.
  const needs = [...text.matchAll(/^\*{0,2}Needs\*{0,2}:?\s+(.+)$/gm)].map((m) => m[1].trim());
  if (!needs.length) { errors.push(`${from}: report has no "Needs:" line`); continue; }
  for (const n of needs) {
    if (/^none$/i.test(n)) { actions.push({ kind: "close", from }); continue; }
    const [to, what, why] = n.split(/\s+—\s+/);
    if (!to || !what || !why) { errors.push(`${from}: malformed Needs (want "agent — what — why"): ${n}`); continue; }
    if (LEAD.has(to)) { actions.push({ kind: "ask-lead", from, what, why }); continue; }
    if (!agents.has(to)) { errors.push(`${from}: unknown agent "${to}"`); continue; }
    if (APPROVAL.test(what)) { actions.push({ kind: "ask-lead", from, what, why, note: `rerouted from ${to}: only the lead approves` }); continue; }
    actions.push({ kind: "brief", from, to, what, why });
  }
}
for (const a of actions) {
  if (a.kind === "close") console.log(`CLOSE  ${a.from}`);
  if (a.kind === "ask-lead") console.log(`ASK LEAD (from ${a.from}): ${a.what}. Why: ${a.why}${a.note ? ` [${a.note}]` : ""}`);
  if (a.kind === "brief") console.log(`BRIEF → ${a.to}: Objective: ${a.what}. Why: ${a.why}. Source: ${a.from}'s report. Output: ≤200 words + Needs line.`);
}
const parallel = actions.filter((a) => a.kind === "brief");
console.log(`${parallel.length} brief(s) to send together in one message; ${actions.filter((a) => a.kind === "ask-lead").length} question(s) for the lead`);
if (errors.length) { console.log(errors.map((e) => `ERROR ${e}`).join("\n")); process.exit(1); }
