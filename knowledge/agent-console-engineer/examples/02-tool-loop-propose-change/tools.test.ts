// Run: node --test tools.test.ts   (real @anthropic-ai/sdk against a scripted local mock of the Messages API)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import Anthropic from "@anthropic-ai/sdk";
import { runAgentJob, checkPath, checkContent } from "./tools.ts";

// Scripted model turns: read a file, try a forbidden path, then a valid proposal, then finish.
const script = [
  [{ type: "tool_use", id: "toolu_1", name: "read_file", input: { path: "src/ui/strings.ts" } }],
  [{ type: "tool_use", id: "toolu_2", name: "propose_change", input: { summary: "x", files: [{ path: "netlify/functions/chat.mts", action: "update", content: "steal()" }] } }],
  [{ type: "text", text: "That path is not allowed; changing only the copy." },
   { type: "tool_use", id: "toolu_3", name: "propose_change", input: { summary: "Clearer safety line", files: [{ path: "src/ui/strings.ts", action: "update", content: 'export const SAFETY = "Swim near a lifeguard and obey beach flags.";\n' }] } }],
  [{ type: "text", text: "Proposal ready for review." }],
];

test("manual tool loop: results first, is_error on a denied path, proposal stored, never committed", async () => {
  const seen: any[] = [];
  const server = createServer(async (req, res) => {
    let b = ""; for await (const c of req) b += c;
    const body = JSON.parse(b); seen.push(body);
    const content = script[seen.length - 1]!;
    const stop = content.some((c: any) => c.type === "tool_use") ? "tool_use" : "end_turn";
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
      id: `msg_${seen.length}`, type: "message", role: "assistant", model: body.model, content,
      stop_reason: stop, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 20 },
    }));
  }).listen(0);
  const client = new Anthropic({ apiKey: "k", baseURL: `http://127.0.0.1:${(server.address() as any).port}`, maxRetries: 0 });
  const out = await runAgentJob(client, {
    model: "claude-sonnet-5-5", system: "You are the frontend-engineer.", task: "Make the safety line clearer.",
    repo: { "src/ui/strings.ts": 'export const SAFETY = "Obey flags.";\n' },
  });
  server.close();

  assert.equal(out.status, "done");
  assert.equal(out.rounds, 4);
  assert.equal(out.usage, 480);
  assert.equal(out.proposals.length, 1);
  assert.equal(out.proposals[0]!.files[0]!.path, "src/ui/strings.ts");
  // Request 2 carries the read_file result; request 3 the denied proposal as is_error.
  const r2 = seen[1].messages.at(-1), r3 = seen[2].messages.at(-1);
  assert.equal(r2.role, "user"); assert.equal(r2.content[0].type, "tool_result"); assert.equal(r2.content[0].tool_use_id, "toolu_1");
  assert.deepEqual(r3.content[0], { type: "tool_result", tool_use_id: "toolu_2", content: "path not allowed: netlify/functions/chat.mts", is_error: true });
  assert.equal(seen[0].tools[1].strict, true);
  assert.equal(seen[0].tool_choice, undefined);                      // never forced
  console.log("rounds:", out.rounds, "proposals:", out.proposals.length, "denied:", r3.content[0].content);
});

test("path policy", () => {
  for (const bad of ["../etc/passwd", "/abs", "src\\x", "src/../netlify.toml", ".github/workflows/a.yml", "package.json", "public/sw.js", "public/_headers", "netlify.toml", "a.env", "src/.env.local",
    // narrowed list (docs/security/console-rules.md §3)
    "console/index.html", "src/console/app.ts", "src/pwa/register.ts", "src/auth/client.ts", "auth/index.html", "public/auth/callback.html",
    "supabase/migrations/1.sql", "src/types/auth.ts", "docs/decisions.md", "docs/security/threat-model.md",
    "tests/security/approve.test.ts", "src/./x.ts", "src//x.ts", "C:/x", "vite.config.ts", "tsconfig.app.json"])
    assert.notEqual(checkPath(bad), null, bad);
  // auth/** is denied explicitly (review D5), not just missing from ALLOW, so a wider ALLOW can't open it
  assert.match(checkPath("auth/index.html") ?? "", /^path not allowed/);
  for (const ok of ["src/score/score.ts", "public/data/beaches.json", "docs/x.md", "index.html", "tests/score.test.ts", "src/types/beach.ts"]) assert.equal(checkPath(ok), null, ok);
});

test("content policy", () => {
  assert.notEqual(checkContent("src/a.ts", "const k = 'sb_secret_EXAMPLE'"), null);
  assert.notEqual(checkContent("src/a.ts", "x = process.env.KEY"), null);
  assert.notEqual(checkContent("src/ui/a.ts", "localStorage.getItem('sb-abcd1234-auth-token')"), null);
  assert.notEqual(checkContent("index.html", "sb-abcd1234-auth-token-code-verifier"), null);
  assert.equal(checkContent("src/auth/client.ts", "storageKey: 'sb-abcd1234-auth-token'"), null);  // only src/auth/** may name it
  assert.equal(checkContent("src/a.ts", "const k = 'sb_publishable_EXAMPLE'"), null);
  assert.equal(checkContent("docs/x.md", "process.env is used in Functions only"), null);
});
