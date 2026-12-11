// Validates .claude/agents/*.md and .claude/skills/*/SKILL.md for a repo root (default: this repo).
// Checks the Claude Code rules (required name/description, no ':' in names, skills preload limit,
// description cap) plus Beach Day conventions (least privilege, only the orchestrator has Agent,
// a "Before you answer" section pointing at an existing knowledge/<name>/ with docs/ and examples/).
// Sources: https://code.claude.com/docs/en/sub-agents , https://code.claude.com/docs/en/skills
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import YAML from "yaml";

let root = resolve(process.argv[2] ?? import.meta.dirname);
if (!process.argv[2]) while (!existsSync(join(root, "CLAUDE.md")) && root !== "/") root = resolve(root, "..");
const KNOWN_TOOLS = new Set(["Read", "Grep", "Glob", "Edit", "Write", "Bash", "WebFetch", "WebSearch", "Skill",
  "Agent", "NotebookEdit", "TodoWrite", "ToolSearch", "LSP", "Monitor", "SendMessage"]);
const errors = [], warnings = [];
const err = (f, m) => errors.push(`${f}: ${m}`);

function frontmatter(path) {
  const text = readFileSync(path, "utf8");
  const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) { err(path, "no YAML frontmatter"); return null; }
  try { return { fm: YAML.parse(m[1]) ?? {}, body: m[2] }; } catch (e) { err(path, `YAML: ${e.message}`); return null; }
}
const listOf = (v) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : []).map((s) => String(s).trim()).filter(Boolean);
const nonEmptyDir = (p) => existsSync(p) && statSync(p).isDirectory() && readdirSync(p).some((n) => !n.startsWith("."));

// Skills
const skillsDir = join(root, ".claude/skills");
const skills = new Set();
for (const dir of existsSync(skillsDir) ? readdirSync(skillsDir) : []) {
  const p = join(skillsDir, dir, "SKILL.md");
  if (!existsSync(p)) { err(`.claude/skills/${dir}`, "missing SKILL.md"); continue; }
  const r = frontmatter(p); if (!r) continue;
  skills.add(dir);
  const desc = String(r.fm.description ?? "");
  if (!desc) err(p, "description is missing (Claude uses it to decide when to apply the skill)");
  if (desc.length + String(r.fm.when_to_use ?? "").length > 1536) err(p, "description + when_to_use exceeds 1,536 characters (truncated)");
  if (r.fm.name && r.fm.name !== dir) err(p, `name "${r.fm.name}" differs from folder "${dir}"`);
  if (!/\buse (when|after|before|to)\b/i.test(desc)) warnings.push(`${p}: description should say when to use it`);
}

// Agents
const agentsDir = join(root, ".claude/agents");
const names = new Set();
const MODELS = new Set(["opus", "sonnet", "haiku", "fable", "inherit"]);
const agents = [];
for (const f of readdirSync(agentsDir).filter((n) => n.endsWith(".md"))) {
  const p = join(agentsDir, f), base = f.slice(0, -3);
  const r = frontmatter(p); if (!r) continue;
  const { fm, body } = r;
  if (!fm.name) err(f, "name is required"); else {
    if (String(fm.name).includes(":")) err(f, "name can't contain ':'");
    if (fm.name !== base) err(f, `name "${fm.name}" should match filename "${base}" (project convention)`);
    if (names.has(fm.name)) err(f, `duplicate name ${fm.name}`); names.add(fm.name);
  }
  if (!fm.description) err(f, "description is required");
  const tools = listOf(fm.tools);
  if (!tools.length) err(f, "tools must be listed (least privilege; omitting inherits everything)");
  for (const t of tools) if (!KNOWN_TOOLS.has(t.replace(/\(.*\)$/, ""))) err(f, `unknown tool "${t}"`);
  if (tools.includes("Agent") && fm.name !== "orchestrator") err(f, "only the orchestrator may have the Agent tool");
  const sk = listOf(fm.skills);
  if (sk.length > 32) err(f, `${sk.length} skills; only the first 32 are preloaded`);
  for (const s of sk) if (!skills.has(s)) err(f, `skill "${s}" has no .claude/skills/${s}/SKILL.md`);
  // Before you answer → knowledge folder
  const bya = body.match(/^## Before you answer\n([\s\S]*?)(?=^## |\Z)/m);
  if (!bya) err(f, 'missing "## Before you answer" section');
  else if (!bya[1].includes(`knowledge/${base}/`)) err(f, `"Before you answer" must point to knowledge/${base}/`);
  else if (!/prefer it over memory/i.test(bya[1])) err(f, '"Before you answer" must say to prefer the knowledge over memory');
  const k = join(root, "knowledge", base);
  if (!nonEmptyDir(join(k, "docs")) || !nonEmptyDir(join(k, "examples"))) err(f, `knowledge/${base}/docs and /examples must exist and be non-empty`);
  for (const h of ["## Role", "## Report format"]) if (!body.includes(h)) warnings.push(`${f}: no "${h}" section`);
  // Brain and personality (docs/agent-brains.md)
  if (!MODELS.has(String(fm.model ?? ""))) err(f, `model must be one of ${[...MODELS].join(", ")} (got "${fm.model ?? ""}")`);
  const pers = body.match(/^## Personality\n([\s\S]*?)(?=^## |(?![\s\S]))/m);
  const who = pers?.[1].match(/^I'm \*\*([A-Z][a-z]+)\*\*/);
  if (!who) err(f, 'missing "## Personality" section starting "I\'m **Name**"');
  else agents.push({ name: base, first: who[1], model: String(fm.model) });
  const rf = body.split("## Report format")[1]?.split(/\n## /)[0] ?? "";
  if (body.includes("## Report format") && !/(\*\*Needs\*\*|Needs:)/.test(rf)) err(f, 'report format must include a Needs field (handoffs or "none")');
}
// Roster cross-check (Beach Day only)
const roster = join(root, "docs/expert-roster.md");
if (existsSync(roster)) { const t = readFileSync(roster, "utf8"); for (const n of names) if (!t.includes(n)) err("docs/expert-roster.md", `agent ${n} not in roster`); }

// Brains cross-check: each agent has a row "| [`name`](...) | **First** | `model` |" (Beach Day only)
const brains = join(root, "docs/agent-brains.md");
if (existsSync(brains)) {
  const t = readFileSync(brains, "utf8");
  for (const a of agents) {
    const row = t.split("\n").find((l) => l.startsWith(`| [\`${a.name}\`]`));
    if (!row) { err("docs/agent-brains.md", `no row for ${a.name}`); continue; }
    const [, , first, model] = row.split("|").map((c) => c.trim());
    if (first !== `**${a.first}**`) err("docs/agent-brains.md", `${a.name}: name ${first} differs from the agent file (**${a.first}**)`);
    if (model !== `\`${a.model}\``) err("docs/agent-brains.md", `${a.name}: model ${model} differs from the agent file (${a.model})`);
  }
  const firsts = agents.map((a) => a.first);
  for (const n of new Set(firsts)) if (firsts.filter((x) => x === n).length > 1) err("docs/agent-brains.md", `first name ${n} is used twice`);
}

warnings.forEach((w) => console.log(`warn  ${w}`));
errors.forEach((e) => console.log(`ERROR ${e}`));
console.log(`${names.size} agents, ${skills.size} skills, ${errors.length} errors, ${warnings.length} warnings  (root: ${root})`);
process.exit(errors.length ? 1 : 0);
