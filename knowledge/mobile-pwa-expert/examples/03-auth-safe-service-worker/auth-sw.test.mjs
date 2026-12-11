// Tests the auth rules for a service worker in real Chromium: Supabase-like origin, /api/*, ?code= URLs, /auth/* pages.
// Run: node auth-sw.test.mjs          (safe worker, must pass)
//      node auth-sw.test.mjs --naive  (deliberately wrong worker, must FAIL: proves the checks bite)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const swFile = process.argv.includes("--naive") ? "sw-naive.js" : "sw.js";
const root = new URL("./site/", import.meta.url).pathname;
const hits = { api: 0, supabasePing: 0, supabasePost: 0 };

const page_html = `<!doctype html><title>auth sw</title><div id=o></div><script src=/app.js></script>
<script>navigator.serviceWorker.register("/${swFile}")</script>`;
const app = createServer(async (req, res) => {
  const p = req.url.split("?")[0];
  if (p === "/api/agents") { hits.api++; return res.writeHead(200, { "cache-control": "no-store" }).end("[]"); }
  if (p === "/sw.js" || p === "/sw-naive.js" || p === "/app.js")
    return res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-cache" }).end(await readFile(root + p));
  res.writeHead(200, { "content-type": "text/html" }).end(page_html);       // "/", "/auth/callback", anything else
}).listen(0);
// Stands in for https://<ref>.supabase.co (a different origin from the app).
const supabase = createServer((req, res) => {
  const p = req.url.split("?")[0];
  if (req.method === "POST") hits.supabasePost++; else hits.supabasePing++;
  res.writeHead(200, { "access-control-allow-origin": "*", "content-type": "text/plain" }).end(p);
}).listen(0);
const A = `http://localhost:${app.address().port}`;
const S = `http://127.0.0.1:${supabase.address().port}`;

const browser = await chromium.launch();
const ctx = await browser.newContext();
const page = await ctx.newPage();
try {
  await page.goto(A + "/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller), "page is controlled by the worker");

  // 1. Calls to the Supabase-like origin always reach the network (GET and POST), never a cache.
  for (let i = 0; i < 2; i++) await page.evaluate((u) => fetch(u).then((r) => r.text()), S + "/auth/v1/user");
  await page.evaluate((u) => fetch(u, { method: "POST", body: "{}", headers: { "content-type": "text/plain" } }).then((r) => r.text()), S + "/auth/v1/token");
  assert.equal(hits.supabasePing, 2, "both GETs to the Supabase origin hit the network");
  assert.equal(hits.supabasePost, 1);
  console.log("1. Supabase-origin GET x2 and POST x1 all reached the network");

  // 2. /api/* is network only.
  for (let i = 0; i < 2; i++) await page.evaluate(() => fetch("/api/agents").then((r) => r.text()));
  assert.equal(hits.api, 2);
  console.log("2. /api/* reached the network both times");

  // 3. Callback-style navigations keep their query and fragment; nothing is stored.
  await page.goto(A + "/?code=abc123&type=recovery#access_token=tok");
  assert.match(await page.textContent("#o"), /search=\?code=abc123&type=recovery hash=#access_token=tok/);
  await page.goto(A + "/auth/callback?code=zzz999");
  assert.match(await page.textContent("#o"), /path=\/auth\/callback/);
  const keys = await page.evaluate(async () => {
    const out = [];
    for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) out.push(r.url);
    return out;
  });
  const bad = keys.filter((u) => /code=|token|access_token|\/auth\/|\/api\/|127\.0\.0\.1/.test(u));
  assert.deepEqual(bad, [], "no auth, API or Supabase URL in Cache Storage");
  assert.deepEqual(keys.map((u) => u.replace(A, "")).sort(), ["/", "/app.js"]);
  console.log("3. ?code= and /auth/* navigations worked; Cache Storage holds only", JSON.stringify(keys.map((u) => u.replace(A, ""))));

  // 4. Offline: the shell opens for /?code=… (ignoreSearch) and for /auth/callback?code=… (exact "/" shell); APIs fail, nothing fakes success.
  await ctx.setOffline(true);
  await page.goto(A + "/?code=abc123");
  assert.match(await page.textContent("#o"), /search=\?code=abc123 /);
  console.log("4a. offline /?code=abc123 opens the shell and keeps the code in the URL");
  await page.goto(A + "/auth/callback?code=zzz999");
  assert.match(await page.textContent("#o"), /path=\/auth\/callback/);
  console.log("4b. offline /auth/callback?code=… opens the shell (page can say: reconnect to finish)");
  const offlineCalls = await page.evaluate((s) => Promise.all([fetch(s + "/auth/v1/user"), fetch("/api/agents")].map((p) => p.then(() => "ok", () => "failed"))), S);
  assert.deepEqual(offlineCalls, ["failed", "failed"]);
  console.log("4c. offline Supabase and /api/* calls fail (nothing served from a cache)");
  console.log("OK (" + swFile + ")");
} catch (e) {
  console.log("FAILED (" + swFile + "): " + String(e.message).split("\n")[0]);
  process.exitCode = 1;
} finally {
  await browser.close(); app.close(); supabase.close();
}
