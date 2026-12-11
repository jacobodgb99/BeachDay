import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { effectiveReferrerPolicy, lintHeaders, parseHeaders, renderHeaders, resolveHeaders, substitute, supabaseOrigin } from "./build-headers.mjs";
import { supabaseProjectOrigin } from "../02-function-guards/guards.ts";

const here = new URL(".", import.meta.url).pathname;
const template = readFileSync(join(here, "_headers.template"), "utf8");
const REF = "https://abcdefghijklmnopqrst.supabase.co";
const env = { VITE_SUPABASE_URL: REF };

test("renders the project origin into connect-src, in every block, and passes the lint", () => {
  const out = renderHeaders(template, env);
  assert.ok(!out.includes("__SUPABASE_ORIGIN__"));
  const blocks = parseHeaders(out);
  assert.deepEqual(blocks.map((b) => b.path), ["/*", "/assets/*", "/sw.js", "/manifest.webmanifest", "/auth/*"]);
  for (const b of blocks) {
    const csp = b.headers.find(([n]) => n === "Content-Security-Policy")[1];
    assert.equal(csp.split(REF).length - 1, 1, `${b.path}: exactly one Supabase origin`);
    assert.match(csp, /connect-src 'self' https:\/\/api\.open-meteo\.com https:\/\/marine-api\.open-meteo\.com https:\/\/geocoding-api\.open-meteo\.com https:\/\/abcdefghijklmnopqrst\.supabase\.co;/);
  }
});

test("the CSP is strict and needs nothing for Google (OAuth is a top-level navigation)", () => {
  const csp = parseHeaders(renderHeaders(template, env))[0].headers.find(([n]) => n === "Content-Security-Policy")[1];
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /form-action 'self'/);
  assert.ok(!/unsafe-|\*/.test(csp));
  assert.ok(!/google/i.test(csp), "no Google host is needed in the CSP");
});

test("the /auth/* block is after /*, never cached, sends no referrer, and repeats the security set", () => {
  const blocks = parseHeaders(renderHeaders(template, env));
  const star = Object.fromEntries(blocks[0].headers);
  const auth = Object.fromEntries(blocks.at(-1).headers);
  assert.equal(auth["Cache-Control"], "no-store");
  assert.equal(auth["Referrer-Policy"], "no-referrer");
  for (const h of ["Content-Security-Policy", "X-Content-Type-Options", "Permissions-Policy"]) assert.equal(auth[h], star[h], h);
  assert.equal(star["Cache-Control"], undefined, "/* sets no Cache-Control, so nothing combines with the per-path rules");
});

test("cache rules: sw.js and the manifest revalidate, hashed assets are immutable", () => {
  const blocks = Object.fromEntries(parseHeaders(renderHeaders(template, env)).map((b) => [b.path, Object.fromEntries(b.headers)]));
  assert.equal(blocks["/sw.js"]["Cache-Control"], "no-cache");
  assert.equal(blocks["/manifest.webmanifest"]["Cache-Control"], "no-cache");
  assert.equal(blocks["/assets/*"]["Cache-Control"], "public, max-age=31536000, immutable");
});

test("rejects every project URL that is not https://<ref>.supabase.co (and agrees with the runtime guard)", () => {
  const cases = [
    undefined, "", "http://abcdefghijklmnopqrst.supabase.co", "https://*.supabase.co", "https://evil.example",
    "https://abcdefghijklmnopqrst.supabase.co.evil.example", "https://abcdefghijklmnopqrst.supabase.co/auth/v1",
    "https://abcdefghijklmnopqrst.supabase.co:8443", "https://u@abcdefghijklmnopqrst.supabase.co", "https://a.b.supabase.co",
    "https://auth.beachday.example", "https://abcdefghijklmnopqrst.supabase.co?x=1",
  ];
  for (const bad of cases) {
    assert.equal(supabaseOrigin(bad), null, String(bad));
    assert.throws(() => renderHeaders(template, { VITE_SUPABASE_URL: bad }), /VITE_SUPABASE_URL must be exactly/, String(bad));
  }
  for (const v of [REF, REF + "/", ...cases]) assert.equal(supabaseOrigin(v), supabaseProjectOrigin(v), `build and runtime agree on ${v}`);
});

test("the lint bites: each of these broken files is rejected", () => {
  const good = renderHeaders(template, env);
  const broken = {
    "unsafe-inline": good.replaceAll("script-src 'self'", "script-src 'self' 'unsafe-inline'"),
    "wildcard host": good.replaceAll(REF, "https://*.supabase.co"),
    "extra connect host": good.replaceAll("connect-src 'self'", "connect-src 'self' https://api.anthropic.com"),
    "no supabase host": good.replaceAll(" " + REF, ""),
    "sw.js cacheable": good.replace("Cache-Control: no-cache\n\n/manifest", "Cache-Control: max-age=600\n\n/manifest"),
    "auth block not no-store": good.replace("Cache-Control: no-store", "Cache-Control: no-cache"),
    "auth block before /*": (() => { const b = good.split(/\n\n(?=\/)/); return [b.at(-1), ...b.slice(0, -1)].join("\n\n"); })(),
    "block missing nosniff": (() => { const [a, b] = good.split("/sw.js\n"); return a + "/sw.js\n" + b.replace("  X-Content-Type-Options: nosniff\n", ""); })(),
    "Cache-Control on /*": good.replace("/*\n  Content-Security-Policy", "/*\n  Cache-Control: max-age=60\n  Content-Security-Policy"),
    "unreplaced placeholder": good.replace(REF, "__SUPABASE_ORIGIN__"),
  };
  for (const [label, text] of Object.entries(broken)) {
    assert.notEqual(text, good, `${label}: the mutation changed the file`);
    assert.ok(lintHeaders(text, { supabase: REF }).length > 0, `${label}: lint must report a problem`);
  }
  assert.deepEqual(lintHeaders(good, { supabase: REF }), []);
  assert.throws(() => substitute("/*\n  X-Test: 1\n", REF), /no __SUPABASE_ORIGIN__/);
});

// Netlify's docs don't say how /* and /auth/* combine. Prove the design is safe in every plausible case.
test("under every way Netlify might combine overlapping blocks, /auth/callback is never weaker than the site default", () => {
  const blocks = parseHeaders(renderHeaders(template, env));
  const star = Object.fromEntries(blocks[0].headers);
  const rank = { "no-referrer": 2, "strict-origin-when-cross-origin": 1 };
  const results = {};
  for (const mode of ["merge", "collapse", "first", "last"]) {
    const h = resolveHeaders(blocks, "/auth/callback", mode);
    results[mode] = h;
    // CSP: one policy, or the same policy repeated (a comma list of identical policies is still that policy)
    const policies = new Set(h["content-security-policy"].split(/,\s*(?=default-src)/));
    assert.deepEqual([...policies], [star["Content-Security-Policy"]], `${mode}: CSP`);
    assert.match(h["x-content-type-options"], /^nosniff(, nosniff)*$/, `${mode}: nosniff`);
    const policy = effectiveReferrerPolicy(h["referrer-policy"]);
    assert.ok(rank[policy] >= 1, `${mode}: referrer policy ${policy} is at least the site default`);
    // a path or query never goes cross-origin under either policy (origin-only at most)
    assert.ok(policy === "no-referrer" || policy === "strict-origin-when-cross-origin");
  }
  // The hardening lands in 3 of the 4 cases. "first" is the only one that keeps just the site default.
  assert.equal(effectiveReferrerPolicy(results.merge["referrer-policy"]), "no-referrer");
  assert.equal(effectiveReferrerPolicy(results.collapse["referrer-policy"]), "no-referrer");
  assert.equal(effectiveReferrerPolicy(results.last["referrer-policy"]), "no-referrer");
  assert.equal(effectiveReferrerPolicy(results.first["referrer-policy"]), "strict-origin-when-cross-origin");
  assert.equal(results.merge["cache-control"], "no-store");
  assert.equal(results.collapse["cache-control"], "no-store", "no other block sets Cache-Control for /auth/*, so nothing is collapsed with it");
});

test("Referrer-Policy header parsing: the last valid token wins, so the order of a collapsed header matters", () => {
  assert.equal(effectiveReferrerPolicy("strict-origin-when-cross-origin, no-referrer"), "no-referrer");
  assert.equal(effectiveReferrerPolicy("no-referrer, strict-origin-when-cross-origin"), "strict-origin-when-cross-origin");
  assert.equal(effectiveReferrerPolicy("no-referrer, not-a-policy"), "no-referrer");
  assert.equal(effectiveReferrerPolicy(undefined), "");
});

test("CLI: writes the file for a good URL; fails and writes nothing for a bad one; never prints the value", () => {
  const dir = mkdtempSync(join(tmpdir(), "bd-headers-"));
  try {
    const run = (url) => spawnSync(process.execPath, [join(here, "build-headers.mjs"), join(here, "_headers.template"), join(dir, "_headers")],
      { env: { PATH: process.env.PATH, VITE_SUPABASE_URL: url }, encoding: "utf8" });
    const ok = run(REF);
    assert.equal(ok.status, 0, ok.stderr);
    assert.ok(readFileSync(join(dir, "_headers"), "utf8").includes(REF));
    rmSync(join(dir, "_headers"));
    const bad = run("https://evil.example/SECRETISH");
    assert.equal(bad.status, 1);
    assert.ok(!existsSync(join(dir, "_headers")));
    assert.ok(!(bad.stdout + bad.stderr).includes("SECRETISH"), "the bad value is not echoed");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
