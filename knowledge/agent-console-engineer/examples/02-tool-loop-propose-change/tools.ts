// The console agent's tools and the manual tool-use loop.
// Docs: https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls
//   - stop_reason "tool_use" → run tools → user message whose content starts with tool_result blocks
//   - failures → tool_result with is_error: true; cap the number of rounds
//   - no forced tool_choice on Opus 5.5 / Sonnet 5.5 (400); use strict tools instead
import type Anthropic from "@anthropic-ai/sdk";

export const TOOLS: Anthropic.Tool[] = [
  {
    name: "read_file",
    description: "Read one text file from the Beach Day repository at the job's base commit. Use before proposing a change to that file.",
    input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"], additionalProperties: false },
    strict: true,
  } as Anthropic.Tool,
  {
    name: "propose_change",
    description: "Store a proposed change for the human to review. This never commits; the human must click Approve. Only allow-listed paths are accepted.",
    input_schema: {
      type: "object",
      properties: {
        summary: { type: "string" },
        files: { type: "array", items: { type: "object", properties: {
          path: { type: "string" }, action: { type: "string", enum: ["create", "update", "delete"] }, content: { type: "string" },
        }, required: ["path", "action", "content"], additionalProperties: false } },
      },
      required: ["summary", "files"], additionalProperties: false,
    },
    strict: true,
  } as Anthropic.Tool,
];

// Path policy, a regex copy of the authoritative list in docs/security/console-rules.md §3 (security-expert).
// The full implementation with glob matching and the service_role JWT check is security-expert's example 03.
const ALLOW = [/^src\//, /^public\//, /^tests\//, /^docs\//, /^index\.html$/, /^README\.md$/];
const DENY = [
  /^netlify\//, /^netlify\.toml$/, /^public\/_headers$/, /^public\/_redirects$/, /^public\/sw\.js$/, /^\.claude\//, /^\.github\//,
  /^package(-lock)?\.json$/, /^pnpm-lock\.yaml$/, /^vite\.config\./, /^tsconfig[^/]*\.json$/, /(^|\/)\.env/, /\.pem$/, /\.key$/,
  /^console\//, /^src\/console\//, /^src\/pwa\//,                          // the console's own UI; install/update code
  /^src\/auth\//, /^auth\//, /^public\/auth\//, /^supabase\//, /^src\/types\/auth\.ts$/, // sign-in code, the /auth/ landing (Vite entry auth/index.html) and pages, RLS, the guard's contract (D-007)
  /^docs\/decisions\.md$/, /^docs\/security\//, /^tests\/security\//,        // the rules and the tests that enforce them
];
export function checkPath(p: string): string | null {
  if (!p || p.length > 200 || p.startsWith("/") || p.includes("\\") || p.includes("\0") || /^[A-Za-z]:/.test(p)) return "invalid path";
  if (p.split("/").some(s => s === ".." || s === "." || s === "")) return "invalid path";
  if (DENY.some(r => r.test(p))) return `path not allowed: ${p}`;
  if (!ALLOW.some(r => r.test(p))) return `path not on the allow-list: ${p}`;
  return null;
}
const SECRET = /sk-ant-|github_pat_|gh[pousr]_|BEGIN [A-Z ]*PRIVATE KEY|sb_secret_/;
const SESSION_KEY = /sb-[a-z0-9]+-auth-token/;   // supabase-js storage key (and its -code-verifier); only src/auth/** may name it
export function checkContent(path: string, content: string): string | null {
  if (SECRET.test(content)) return `secret-like content in ${path}`;
  if (path.startsWith("src/") && content.includes("process.env")) return `process.env in ${path}`;
  if (!path.startsWith("src/auth/") && SESSION_KEY.test(content)) return `Supabase session key named outside src/auth/: ${path}`;
  return null;
}

export type Repo = Record<string, string>;
export type Proposal = { summary: string; files: { path: string; action: string; content: string }[] };

export function runTool(name: string, input: any, repo: Repo, proposals: Proposal[]): { content: string; is_error?: true } {
  if (name === "read_file") {
    const err = checkPath(input.path); if (err) return { content: err, is_error: true };
    return input.path in repo ? { content: repo[input.path]! } : { content: `not found: ${input.path}`, is_error: true };
  }
  if (name === "propose_change") {
    if (!Array.isArray(input.files) || input.files.length === 0 || input.files.length > 10) return { content: "1–10 files per proposal", is_error: true };
    for (const f of input.files) {
      const err = checkPath(f.path); if (err) return { content: err, is_error: true };
      if (f.content.length > 200_000) return { content: `too large: ${f.path}`, is_error: true };
      const bad = checkContent(f.path, f.content); if (bad) return { content: bad, is_error: true };
    }
    proposals.push(input);
    return { content: `Stored proposal #${proposals.length}. The human will review it; nothing is committed yet.` };
  }
  return { content: `unknown tool ${name}`, is_error: true };
}

export async function runAgentJob(client: Anthropic, opts: { model: string; system: string; task: string; repo: Repo; maxRounds?: number }) {
  const proposals: Proposal[] = [];
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: opts.task }];
  let usage = 0;
  for (let round = 0; round < (opts.maxRounds ?? 20); round++) {
    const res = await client.messages.create({ model: opts.model, max_tokens: 4096, system: opts.system, tools: TOOLS, messages });
    usage += res.usage.input_tokens + res.usage.output_tokens;
    if (res.stop_reason === "refusal") return { status: "refused" as const, proposals, usage };
    if (res.stop_reason !== "tool_use") {
      const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map(b => b.text).join("");
      return { status: "done" as const, text, proposals, usage, rounds: round + 1 };
    }
    messages.push({ role: "assistant", content: res.content });
    const results: Anthropic.ToolResultBlockParam[] = res.content
      .filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use")
      .map(b => ({ type: "tool_result", tool_use_id: b.id, ...runTool(b.name, b.input, opts.repo, proposals) }));
    messages.push({ role: "user", content: results });          // tool_result blocks first (and only)
  }
  return { status: "max_rounds" as const, proposals, usage };
}
