// Real Chromium test: does Supabase Auth (sign up, sign in, reset, OTP, sign out, Continue with Google via PKCE)
// work under our strict CSP, with nothing beyond `connect-src https://<ref>.supabase.co`? Is the callback page
// served no-store and without a Referer? A local fake stands in for https://<ref>.supabase.co.
// Run: node csp-browser.test.mjs            (must pass)
//      node csp-browser.test.mjs --broken   (CSP without the Supabase origin: must FAIL, proves the check bites)
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { rolldown } from "rolldown";
import { parseHeaders, resolveHeaders, substitute } from "./build-headers.mjs";

const here = new URL(".", import.meta.url).pathname;
const broken = process.argv.includes("--broken");
const template = readFileSync(join(here, "_headers.template"), "utf8");
const KEY = "sb_publishable_EXAMPLE0123456789abcdef";
const EMAIL = "someone@example.com";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const fakeJwt = () => [b64({ alg: "ES256", typ: "JWT", kid: "EXAMPLE" }), b64({
  sub: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated",
  session_id: "00000000-0000-4000-8000-0000000000aa", exp: Math.floor(Date.now() / 1000) + 900,
}), "EXAMPLEsig"].join(".");
const user = () => ({ id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", email: EMAIL,
  app_metadata: { provider: "email" }, user_metadata: {}, created_at: new Date().toISOString() });
const session = () => ({ access_token: fakeJwt(), token_type: "bearer", expires_in: 900, expires_at: Math.floor(Date.now() / 1000) + 900,
  refresh_token: "EXAMPLErefresh", user: user() });

async function bundle(entry) {
  const b = await rolldown({ input: join(here, entry), platform: "browser", logLevel: "silent" });
  const { output } = await b.generate({ format: "iife", minify: true });
  await b.close();
  return output[0].code;
}
const bundles = { "auth-js": await bundle("entry-auth-js.mjs"), "supabase-js": await bundle("entry-supabase-js.mjs") };

// ---- fake https://<ref>.supabase.co ----
const seen = [];
const supa = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*",
    "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS" };
  if (req.method === "OPTIONS") return res.writeHead(204, cors).end();
  let body = ""; for await (const c of req) body += c;
  seen.push({ method: req.method, path: u.pathname, query: u.searchParams, referer: req.headers.referer, body });
  const j = (code, o) => res.writeHead(code, { ...cors, "content-type": "application/json" }).end(JSON.stringify(o));
  if (u.pathname === "/auth/v1/authorize") { // top-level navigation: bounce back with a code, like Supabase after Google
    return res.writeHead(302, { location: `${u.searchParams.get("redirect_to")}?code=EXAMPLEcode` }).end();
  }
  if (u.pathname === "/auth/v1/signup") return j(200, user());
  if (u.pathname === "/auth/v1/token" || u.pathname === "/auth/v1/verify") return j(200, session());
  if (u.pathname === "/auth/v1/recover") return j(200, {});
  if (u.pathname === "/auth/v1/logout") return res.writeHead(204, cors).end();
  j(404, { error: "not found" });
}).listen(0);
const S = `http://127.0.0.1:${supa.address().port}`;

// ---- the app: serves headers the way _headers.template says, under a chosen "Netlify combination" mode ----
let blocks, mode, code;
const callbackHeaders = [];
const app = createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  const h = resolveHeaders(blocks, p, mode);
  if (p.startsWith("/auth/")) callbackHeaders.push(h);
  if (p === "/config.js") return res.writeHead(200, { ...h, "content-type": "text/javascript" }).end(`window.__BD=${JSON.stringify({ supabase: S, key: KEY })};`);
  if (p === "/bundle.js") return res.writeHead(200, { ...h, "content-type": "text/javascript" }).end(code);
  res.writeHead(200, { ...h, "content-type": "text/html" }).end(
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>auth csp</title><body><script src="/config.js"></script><script src="/bundle.js"></script></body></html>`);
}).listen(0);
const A = `http://localhost:${app.address().port}`;

const browser = await chromium.launch();
async function scenario(lib, m, { origin = !broken } = {}) {
  blocks = parseHeaders(substitute(template, origin ? S : "")); // "" = a CSP that forgot the Supabase origin
  mode = m; code = bundles[lib]; seen.length = 0; callbackHeaders.length = 0;
  const page = await (await browser.newContext()).newPage();
  const cspMessages = [];
  page.on("console", (msg) => { if (/Content Security Policy|violates the following/i.test(msg.text())) cspMessages.push(msg.text()); });
  await page.addInitScript(() => {
    window.__v = [];
    document.addEventListener("securitypolicyviolation", (e) => window.__v.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.goto(A + "/");
  const r = await page.evaluate(async (email) => {
    const msg = (x) => x.error?.message ?? null;
    const o = {};
    o.signUp = msg(await bd.signUp({ email, password: "EXAMPLE-passw0rd-long" }));
    o.signIn = msg(await bd.signInWithPassword({ email, password: "EXAMPLE-passw0rd-long" }));
    o.hasSession = !!(await bd.getSession()).data.session;
    o.reset = msg(await bd.resetPasswordForEmail(email, { redirectTo: location.origin + "/auth/confirm" }));
    o.otp = msg(await bd.verifyOtp({ email, token: "123456", type: "signup" }));
    o.signOut = msg(await bd.signOut({ scope: "local" }));
    o.afterSignOut = !!(await bd.getSession()).data.session;
    return { ...o, violations: window.__v };
  }, EMAIL);
  // Continue with Google: a top-level navigation to the fake, then back to /auth/callback?code=...
  await Promise.all([
    page.waitForURL(/\/auth\/callback\?code=/, { timeout: 10000 }).catch(() => {}),
    page.evaluate(() => bd.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + "/auth/callback" } })).catch(() => {}),
  ]);
  let signedInAfterOAuth = false;
  if (page.url().includes("/auth/callback")) {
    signedInAfterOAuth = await page.waitForFunction(async () => (await bd.getSession()).data.session !== null, null, { timeout: 5000 }).then(() => true, () => false);
  }
  const callbackViolations = page.url().includes("/auth/callback") ? await page.evaluate(() => window.__v) : [];
  const urlAfter = page.url();
  await page.context().close();
  return { r, seen: [...seen], signedInAfterOAuth, callbackViolations, cspMessages, urlAfter, callbackHeaders: [...callbackHeaders] };
}

let failures = 0;
const check = (label, fn) => { try { fn(); console.log(`PASS  ${label}`); } catch (e) { failures++; console.log(`FAIL  ${label}: ${e.message.split("\n")[0]}`); } };

try {
  for (const lib of ["auth-js", "supabase-js"]) {
    for (const m of ["merge", "collapse", "last", "first"]) {
      const s = await scenario(lib, m);
      const tag = `${lib} / netlify-combines=${m}`;
      check(`${tag}: no CSP violation on / or on /auth/callback`, () => {
        assert.deepEqual([...s.r.violations, ...s.callbackViolations], []);
        assert.deepEqual(s.cspMessages, []);
      });
      check(`${tag}: sign up, sign in, reset, OTP, sign out all work`, () => {
        assert.deepEqual([s.r.signUp, s.r.signIn, s.r.reset, s.r.otp, s.r.signOut], [null, null, null, null, null]);
        assert.equal(s.r.hasSession, true);
        assert.equal(s.r.afterSignOut, false);
      });
      check(`${tag}: Google PKCE round trip returns signed in and strips ?code=`, () => {
        const auth = s.seen.find((x) => x.path === "/auth/v1/authorize");
        assert.ok(auth, "authorize was requested (top-level navigation)");
        assert.equal(auth.query.get("provider"), "google");
        assert.ok(auth.query.get("code_challenge"), "PKCE code_challenge sent");
        assert.equal(auth.query.get("code_challenge_method")?.toLowerCase(), "s256");
        const ex = s.seen.find((x) => x.path === "/auth/v1/token" && x.query.get("grant_type") === "pkce");
        assert.ok(ex && JSON.parse(ex.body).code_verifier, "code exchanged with a verifier");
        assert.equal(s.signedInAfterOAuth, true);
        assert.ok(!s.urlAfter.includes("code="), "?code= removed from the address bar");
      });
      check(`${tag}: cross-origin Referer is origin-only from /, absent or origin-only from /auth/callback, never a path or code`, () => {
        for (const x of s.seen) {
          if (x.referer === undefined) continue;
          assert.equal(x.referer, A + "/", `${x.path}: Referer must be the bare origin`);
        }
        const ex = s.seen.find((x) => x.path === "/auth/v1/token" && x.query.get("grant_type") === "pkce");
        const expected = m === "first" ? A + "/" : undefined; // "first match only" keeps just the site default
        assert.equal(ex.referer, expected);
      });
      check(`${tag}: /auth/callback is served with a CSP${m === "first" ? "" : ", no-store and no-referrer"}`, () => {
        assert.ok(s.callbackHeaders.length > 0);
        for (const h of s.callbackHeaders) {
          assert.ok(h["content-security-policy"]);
          assert.equal(h["x-content-type-options"].split(",")[0], "nosniff");
          if (m !== "first") { assert.equal(h["cache-control"], "no-store"); assert.match(h["referrer-policy"], /no-referrer$/); }
        }
      });
    }
  }
  if (!broken) {
    // Control: a CSP that forgot the Supabase origin must be caught by this harness.
    const s = await scenario("auth-js", "merge", { origin: false });
    check("control: without the Supabase origin the CSP blocks sign-in and the harness sees it", () => {
      console.log("DEBUG", JSON.stringify({ v: s.r.violations, c: s.cspMessages, signIn: s.r.signIn, signUp: s.r.signUp }));
      assert.ok(s.r.violations.some((v) => v.startsWith("connect-src")), "a connect-src violation is recorded");
      assert.ok(s.r.signIn, "sign-in fails");
    });
  }
} finally {
  await browser.close(); app.close(); supa.close();
}
console.log(failures === 0 ? "all CSP/auth browser checks passed" : `${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
