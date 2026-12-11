// Run: node --test allowlist.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkPath, validateProposal } from "./allowlist.ts";
import { scan } from "./scan-dist.ts";

test("bypass attempts from docs/05 §1.2 are rejected", () => {
  const attempts = ["netlify/functions/x.mts", "../etc/passwd", "src/../netlify.toml", "./src/a.ts", ".github/workflows/a.yml",
    "package.json", "public/sw.js", "public/_headers", "/etc/passwd", "C:/x", "src\\a.ts", "src/a\0.ts", "src//a.ts",
    ".claude/agents/orchestrator.md", "src/.env.local", "public/cert.pem", "vite.config.ts", "tsconfig.json", "x".repeat(201)];
  for (const p of attempts) assert.notEqual(checkPath(p), null, p);
});
test("normal app paths are allowed", () => {
  for (const p of ["src/score/score.ts", "src/ui/a/b/c.ts", "public/data/beaches.json", "public/icons/icon-192.png", "tests/e2e/a.spec.ts", "docs/x.md", "index.html", "console/index.html", "README.md"])
    assert.equal(checkPath(p), null, p);
});
test("content checks: secrets, process.env in src, size, file count", () => {
  assert.deepEqual(validateProposal([{ path: "src/a.ts", action: "update", content: "const k = 'sk-ant-api03-abcdefghijklmnop';" }]), ["Anthropic key pattern in src/a.ts"]);
  assert.deepEqual(validateProposal([{ path: "src/a.ts", action: "update", content: "fetch(process.env.X)" }]), ["process.env in browser code: src/a.ts"]);
  assert.equal(validateProposal([{ path: "docs/a.md", action: "update", content: "x".repeat(210_000) }])[0], "too large: docs/a.md");
  assert.match(validateProposal(Array.from({ length: 11 }, (_, i) => ({ path: `docs/${i}.md`, action: "create", content: "" })))[0]!, /1–10 files/);
  assert.deepEqual(validateProposal([{ path: "docs/old.md", action: "delete" }]), []);
});
test("dist scan finds an embedded env value and a key prefix, and passes a clean build", () => {
  const dir = mkdtempSync(join(tmpdir(), "dist-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<h1>Beach Day</h1>");
  writeFileSync(join(dir, "assets", "app.js"), "console.log('ok')");
  assert.deepEqual(scan(dir, { SESSION_SECRET: "super-secret-session-value" }), []);
  writeFileSync(join(dir, "assets", "leak.js"), "const s='super-secret-session-value'; const t='github_pat_11ABCDEFGHIJKLMNOPQRSTUV';");
  const hits = scan(dir, { SESSION_SECRET: "super-secret-session-value" });
  rmSync(dir, { recursive: true });
  assert.equal(hits.length, 2);
  assert.ok(hits.every(h => !h.includes("super-secret")), "the report never prints the secret");
});
