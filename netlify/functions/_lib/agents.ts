// Agent definitions of the deployed commit: `.claude/agents/*.md` (frontmatter + body), their preloaded skills
// (`.claude/skills/<name>/SKILL.md`) and their knowledge notes (`knowledge/<id>/docs/*.md`, examples' README.md).
// netlify.toml `included_files` bundles exactly these files with the Functions; paths are cwd-relative.
// Never a static file under dist/: the list is served only by GET /api/agents behind the guard (doc 04 §2).
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { AgentSummary, ClaudeModelId, Effort, KnowledgeFile, ModelAlias } from "../../../src/types/console.ts";
import { deps } from "./deps.ts";

// ─── Model map (the one place; review when the models overview changes) ─────

/** Claude Code alias → API model ID (doc 04 §2; knowledge/agent-console-engineer/docs/claude-models.md). */
export const MODEL_BY_ALIAS: Readonly<Record<ModelAlias, ClaudeModelId>> = {
  opus: "claude-opus-5-5",
  inherit: "claude-opus-5-5",
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
  fable: "claude-fable-5-2",
};
const MODEL_IDS: ReadonlySet<string> = new Set<ClaudeModelId>(["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"]);
const EFFORTS: ReadonlySet<string> = new Set<Effort>(["low", "medium", "high", "xhigh", "max"]);

/** Alias or allow-listed full ID → API ID. Missing or unknown values fall back to opus; nothing else reaches the API. */
export function modelFor(model: string | null | undefined): ClaudeModelId {
  if (model && model in MODEL_BY_ALIAS) return MODEL_BY_ALIAS[model as ModelAlias];
  if (model && MODEL_IDS.has(model)) return model as ClaudeModelId;
  return MODEL_BY_ALIAS.opus;
}

// ─── Frontmatter (strict subset parser) ─────────────────────────────────────

export type Frontmatter = Record<string, string | string[]>;

/**
 * Parses the YAML subset our agent files use: `key: value` (plain, "double" or 'single' quoted) and
 * `key:` followed by `  - item` lines, or a `[a, b]` flow list. Anything else makes the file invalid (null),
 * which is what Claude Code does with YAML it can't parse. No eval, no YAML tags, no anchors.
 */
export function parseFrontmatter(text: string): { data: Frontmatter; body: string } | null {
  const src = text.replace(/^﻿/, "").replace(/\r\n/g, "\n");
  if (!src.startsWith("---\n")) return null;
  const end = src.indexOf("\n---", 4);
  if (end < 0) return null;
  const after = src.slice(end + 4);
  if (after !== "" && !after.startsWith("\n")) return null;
  const lines = src.slice(4, end).split("\n");
  const data: Frontmatter = {};
  let listKey: string | null = null;
  for (const raw of lines) {
    if (raw.trim() === "" || raw.trimStart().startsWith("#")) continue;
    const item = /^\s+-\s+(.*)$/.exec(raw);
    if (item) {
      if (listKey === null) return null;
      const v = scalar(item[1]!);
      if (v === null) return null;
      (data[listKey] as string[]).push(v);
      continue;
    }
    const kv = /^([A-Za-z_][A-Za-z0-9_-]*):(?:\s+(.*))?$/.exec(raw);
    if (!kv) return null;
    const key = kv[1]!;
    const rest = (kv[2] ?? "").trim();
    if (key in data) return null;                       // duplicate key
    if (rest === "") { data[key] = []; listKey = key; continue; }
    listKey = null;
    if (rest.startsWith("[")) {
      if (!rest.endsWith("]")) return null;
      const inner = rest.slice(1, -1).trim();
      const items = inner === "" ? [] : inner.split(",").map((s) => scalar(s.trim()));
      if (items.some((s) => s === null)) return null;
      data[key] = items as string[];
      continue;
    }
    const v = scalar(rest);
    if (v === null) return null;
    data[key] = v;
  }
  return { data, body: after.replace(/^\n/, "") };
}

function scalar(s: string): string | null {
  if (s.startsWith('"')) {
    if (!s.endsWith('"') || s.length < 2) return null;
    try { return JSON.parse(s) as string; } catch { return null; }
  }
  if (s.startsWith("'")) {
    if (!s.endsWith("'") || s.length < 2) return null;
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (/^[&*!|>%@`{]/.test(s)) return null;             // anchors, tags, block scalars, flow maps: not our subset
  return s.replace(/\s+#.*$/, "");
}

// ─── Body sections ──────────────────────────────────────────────────────────

/** The `## Personality` section's text (until the next `## ` heading), or "". */
export function personalitySection(body: string): string {
  const start = /^## Personality[ \t]*$/m.exec(body);
  if (!start) return "";
  const rest = body.slice(start.index + start[0].length);
  const next = /^## /m.exec(rest);
  return (next ? rest.slice(0, next.index) : rest).trim();
}

/** First name from "I'm **Name**" in the personality section, or null. */
export function personaName(personality: string): string | null {
  return /I['’]m \*\*([^*\n]{1,40})\*\*/.exec(personality)?.[1]?.trim() ?? null;
}

/** Markdown → plain text excerpt for the agent card (no HTML is produced; the UI renders it with textContent). */
function plainExcerpt(md: string, max = 600): string {
  const text = md
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// ─── Loading ────────────────────────────────────────────────────────────────

const AGENT_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

export interface Agent {
  readonly summary: AgentSummary;
  /** The whole body of the agent file (the instructions Claude Code uses as its system prompt). */
  readonly instructions: string;
}

async function tryRead(path: string): Promise<string | null> {
  try { return await readFile(path, "utf8"); } catch { return null; }
}

async function tryList(dir: string): Promise<string[]> {
  try { return (await readdir(dir)).sort(); } catch { return []; }
}

const firstHeading = (md: string, fallback: string) => /^#{1,3}\s+(.+)$/m.exec(md)?.[1]?.trim() ?? fallback;

/** knowledge/<id>/docs/*.md and knowledge/<id>/examples/<x>/README.md, sorted by path. */
async function knowledgeFiles(root: string, id: string): Promise<{ file: KnowledgeFile; text: string }[]> {
  const out: { file: KnowledgeFile; text: string }[] = [];
  for (const name of await tryList(join(root, "knowledge", id, "docs"))) {
    if (!name.endsWith(".md")) continue;
    const path = `knowledge/${id}/docs/${name}`;
    const text = await tryRead(join(root, path));
    if (text !== null) out.push({ file: { path, title: firstHeading(text, name) }, text });
  }
  for (const ex of await tryList(join(root, "knowledge", id, "examples"))) {
    const path = `knowledge/${id}/examples/${ex}/README.md`;
    const text = await tryRead(join(root, path));
    if (text !== null) out.push({ file: { path, title: firstHeading(text, ex) }, text });
  }
  return out.sort((a, b) => (a.file.path < b.file.path ? -1 : a.file.path > b.file.path ? 1 : 0));
}

function toSummary(id: string, fm: Frontmatter, body: string, knowledge: KnowledgeFile[]): AgentSummary | null {
  const name = fm.name, description = fm.description;
  // Claude Code skips files without name or description, or with a ':' in the name.
  if (typeof name !== "string" || name === "" || name.includes(":") || name.startsWith("-") || name.length > 256) return null;
  if (typeof description !== "string" || description === "") return null;
  const model = typeof fm.model === "string" && (fm.model in MODEL_BY_ALIAS || MODEL_IDS.has(fm.model))
    ? (fm.model as ModelAlias | ClaudeModelId) : null;
  const effort = typeof fm.effort === "string" && EFFORTS.has(fm.effort) ? (fm.effort as Effort) : null;
  const skills = Array.isArray(fm.skills) ? fm.skills.filter((s) => SKILL_NAME.test(s)) : [];
  const personality = personalitySection(body);
  return {
    id, name, description, model, modelId: modelFor(model), effort,
    persona: personaName(personality),
    personality: plainExcerpt(personality),
    skills, knowledge,
  };
}

/** Every valid agent of the deployed commit, sorted by id. */
export async function listAgents(): Promise<AgentSummary[]> {
  const root = deps().repoRoot();
  const out: AgentSummary[] = [];
  for (const file of await tryList(join(root, ".claude", "agents"))) {
    if (!file.endsWith(".md")) continue;
    const id = file.slice(0, -3);
    if (!AGENT_ID.test(id)) continue;
    const agent = await loadAgent(id);
    if (agent) out.push(agent.summary);
  }
  return out;
}

/** One agent by id (the file name without `.md`), or null for an unknown or invalid id. */
export async function loadAgent(id: unknown): Promise<Agent | null> {
  if (typeof id !== "string" || !AGENT_ID.test(id)) return null;
  const root = deps().repoRoot();
  const text = await tryRead(join(root, ".claude", "agents", `${id}.md`));
  if (text === null) return null;
  const parsed = parseFrontmatter(text);
  if (!parsed) return null;
  const knowledge = await knowledgeFiles(root, id);
  const summary = toSummary(id, parsed.data, parsed.body, knowledge.map((k) => k.file));
  return summary ? { summary, instructions: parsed.body } : null;
}

/** Caps on what goes into the cached system prompt (cost control; cached reads are 5 % of input on Opus/Sonnet 5.5). */
export const PROMPT_CAPS = { skillsBytes: 120_000, knowledgeBytes: 120_000 } as const;

/**
 * The stable part of the agent's system prompt: its instructions, its preloaded skills and its knowledge notes
 * (docs only; examples' READMEs are listed, not inlined). Deterministic order, so the prompt cache hits.
 */
export async function agentContext(agent: Agent): Promise<string> {
  const root = deps().repoRoot();
  const parts: string[] = [`<agent_instructions id="${agent.summary.id}">\n${agent.instructions.trim()}\n</agent_instructions>`];

  let used = 0;
  const skills: string[] = [];
  for (const s of agent.summary.skills) {
    const text = await tryRead(join(root, ".claude", "skills", s, "SKILL.md"));
    if (text === null) continue;
    const body = parseFrontmatter(text)?.body ?? text;
    if (used + body.length > PROMPT_CAPS.skillsBytes) { skills.push(`<skill name="${s}" omitted="size cap"/>`); continue; }
    used += body.length;
    skills.push(`<skill name="${s}">\n${body.trim()}\n</skill>`);
  }
  if (skills.length) parts.push(`<skills>\n${skills.join("\n")}\n</skills>`);

  used = 0;
  const notes: string[] = [];
  for (const k of agent.summary.knowledge) {
    if (!k.path.includes("/docs/")) { notes.push(`<note path="${k.path}" title="${k.title}" inlined="no"/>`); continue; }
    const text = await tryRead(join(root, k.path));
    if (text === null) continue;
    if (used + text.length > PROMPT_CAPS.knowledgeBytes) { notes.push(`<note path="${k.path}" inlined="no" reason="size cap"/>`); continue; }
    used += text.length;
    notes.push(`<note path="${k.path}">\n${text.trim()}\n</note>`);
  }
  if (notes.length) {
    parts.push(`<knowledge note="Your sourced notes, checked against official docs. Prefer them over memory.">\n${notes.join("\n")}\n</knowledge>`);
  }
  return parts.join("\n\n");
}
