// Browser proof for the PWA layer (Pip). Real Chromium, real public/sw.js, real src/pwa/register.ts.
//   node tests/unit/pwa/sw-proof.playwright.mjs                 # harness mode (default): builds a tiny app around the real files
//   node tests/unit/pwa/sw-proof.playwright.mjs --dist dist     # smoke mode: serve a real build with `vite preview`, register /sw.js
//        (after: BEACHDAY_LOCAL_BUILD=1 npm run build)
// Needs @playwright/test 1.63.0 and its Chromium (the preinstalled one is found automatically). Exit 0 = every check passed.
// Not a Vitest file on purpose (name does not end in .test.*): Tess's Playwright config may adopt it later as tests/e2e/pwa.spec.ts.
// Not covered: WebKit, real iPhone and Android installs, real Open-Meteo and Supabase (stand-ins via context.route).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build, preview } from "vite";
import { chromium } from "@playwright/test";
import { run as stampVersion } from "../../../scripts/write-version.mjs";

const ROOT = resolve(import.meta.dirname, "../../..");
const quiet = { log() {}, warn() {}, error() {} };
const args = process.argv.slice(2);
const distArg = args.includes("--dist") ? resolve(args[args.indexOf("--dist") + 1] ?? "dist") : null;
const step = (msg) => console.log(msg);

const IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const INFO = ["/how-it-works/", "/resources/", "/guide/"];
const COMMIT_A = "a".repeat(40);
const COMMIT_B = "b".repeat(40);

// ---------- harness build: the real sw.js, public/ and register.ts around a one-page app ----------
const tmp = mkdtempSync(join(tmpdir(), "bd-pwa-"));
const harnessDist = join(tmp, "dist");
async function buildHarness(commit) {
  writeFileSync(
    join(tmp, "index.html"),
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Beach Day harness</title>
<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png"></head>
<body><main id="app">shell</main><script type="module" src="/main.ts"></script></body></html>`,
  );
  writeFileSync(
    join(tmp, "main.ts"),
    `import * as pwa from ${JSON.stringify(join(ROOT, "src/pwa/register.ts"))};\n(window as unknown as { __pwa: typeof pwa }).__pwa = pwa;\nvoid pwa.initPwa();\n`,
  );
  await build({ configFile: false, root: tmp, logLevel: "silent", publicDir: join(ROOT, "public"), build: { outDir: harnessDist, emptyOutDir: true } });
  assert.equal(stampVersion([harnessDist], { COMMIT_REF: commit }, quiet), 0);
}

// ---------- servers ----------
const hits = new Map(); // path -> number of requests that reached the Node server (proves "network", not "cache")
const count = (p) => hits.get(p) ?? 0;
const server = { close: async () => {}, url: "" };
async function startServer(outDir, withMiddleware) {
  const plugin = {
    name: "bd-pwa-proof",
    configurePreviewServer(s) {
      if (!withMiddleware) return;
      s.middlewares.use((req, res, next) => {
        const path = (req.url ?? "").split("?")[0];
        const page = (title) => {
          hits.set(path, count(path) + 1);
          res.setHeader("content-type", "text/html; charset=utf-8").end(`<!doctype html><title>${title}</title><body>${title}</body>`);
        };
        if (path === "/api/ping") {
          hits.set(path, count(path) + 1);
          res.setHeader("content-type", "application/json").setHeader("cache-control", "no-store").end(JSON.stringify({ n: count(path) }));
        } else if (INFO.includes(path)) page(`${path} page`);
        else if (path === "/other/") page("other page");
        else if (path === "/console/") page("console page");
        else if (path.startsWith("/auth/")) page("auth page");
        else next();
      });
    },
  };
  const srv = await preview({
    configFile: false, root: tmp, logLevel: "silent", appType: "mpa", plugins: [plugin],
    build: { outDir }, preview: { host: "127.0.0.1", port: 0, strictPort: false },
  });
  const addr = srv.httpServer.address();
  server.url = `http://127.0.0.1:${addr.port}`;
  server.close = () => new Promise((r) => srv.httpServer.close(() => r()));
}

// ---------- page helpers ----------
const cacheMap = (page) =>
  page.evaluate(async () => {
    const out = {};
    for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).map((r) => { const u = new URL(r.url); return u.origin === location.origin ? u.pathname + u.search : u.href; });
    return out;
  });
const flat = (m) => Object.values(m).flat();
const swVersion = (page) =>
  page.evaluate(() => new Promise((res) => {
    navigator.serviceWorker.addEventListener("message", (e) => res(e.data), { once: true });
    navigator.serviceWorker.controller.postMessage({ type: "GET_VERSION" });
  }));
const waitControlled = (page) => page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 15000 });

const browser = await chromium.launch();
let failed = false;
try {
  if (distArg) {
    // ---------- smoke mode: a real dist ----------
    await startServer(distArg, false);
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(`${server.url}/`);
    await page.evaluate(() => navigator.serviceWorker.register("/sw.js", { scope: "/" }));
    await page.evaluate(() => navigator.serviceWorker.ready);
    await waitControlled(page);
    const caches1 = await cacheMap(page);
    const shell = Object.keys(caches1).find((k) => k.startsWith("beachday-shell-"));
    assert.ok(shell && !shell.includes("__BUILD_ID__"), `shell cache named from the build (got ${shell})`);
    for (const p of ["/", "/offline.html", "/offline.css", "/offline.js"]) assert.ok(caches1[shell].includes(p), `precached ${p}`);
    step(`S1. real dist: worker installed, controls the page, precache ${shell} holds ${caches1[shell].length} files`);
    await ctx.setOffline(true);
    for (const p of ["/how-it-works/", "/resources/", "/guide/"]) assert.ok(caches1[shell].includes(p), `info page ${p} precached (needs the page in dist)`);
    const t = await ctx.newPage();
    await t.goto(`${server.url}/guide/`);
    assert.ok((await t.locator("h1").count()) > 0 && !/offline/i.test(await t.locator("h1").first().textContent()), "offline /guide/ opens the precached page");
    await t.close();
    const t2 = await ctx.newPage();
    await t2.goto(`${server.url}/not-a-page/`);
    assert.equal(await t2.locator("h1").textContent(), "You're offline");
    step("S2. real dist: offline, /guide/ opens from the precache and an unknown page shows offline.html");
    await ctx.close();
  } else {
    // ---------- harness mode ----------
    await buildHarness(COMMIT_A);
    await startServer(harnessDist, true);
    const ctx = await browser.newContext({ serviceWorkers: "allow" });
    const mock = { omDown: false, om500: false, omHits: 0, sbHits: 0 };
    await ctx.route(/^https:\/\/(api|marine-api)\.open-meteo\.com\//, async (route) => {
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      if (mock.omDown) return route.abort("internetdisconnected");
      mock.omHits++;
      if (mock.om500) return route.fulfill({ status: 500, headers: cors, body: "boom" });
      return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ n: mock.omHits }) });
    });
    await ctx.route(/^https:\/\/abcdefghijklmnopqrst\.supabase\.co\//, async (route) => {
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      mock.sbHits++;
      return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ n: mock.sbHits }) });
    });

    const page = await ctx.newPage();
    await page.goto(`${server.url}/`);
    await page.evaluate(() => { window.__marker = 1; });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await waitControlled(page);

    // 1. install and precache
    const c1 = await cacheMap(page);
    assert.deepEqual(Object.keys(c1).sort(), ["beachday-forecast-v1", "beachday-shell-aaaaaaaaaaaa"].filter((k) => k in c1).sort(), "only our two caches");
    const shell = c1["beachday-shell-aaaaaaaaaaaa"];
    assert.ok(shell, "shell cache is named from the build id (COMMIT_REF)");
    for (const p of ["/", "/offline.html", "/offline.css", "/offline.js", "/manifest.webmanifest", "/icons/icon-192.png", ...INFO]) assert.ok(shell.includes(p), `precached ${p}`);
    assert.ok(shell.some((p) => p.startsWith("/assets/") && p.endsWith(".js")), "the hashed JS that / references is precached");
    assert.equal(await page.evaluate(() => window.__marker), 1, "first install did not reload the page");
    step(`1. SW installed, controls the page without a reload; shell cache beachday-shell-aaaaaaaaaaaa holds ${shell.length} files`);

    // 2. manifest as Chromium parses it
    const cdp = await ctx.newCDPSession(page);
    const { errors, manifest } = await cdp.send("Page.getAppManifest");
    assert.deepEqual(errors, []);
    assert.equal(manifest.display, "kStandalone");
    assert.equal(manifest.icons.length, 3);
    step("2. Chromium parses the manifest: display standalone, 3 icons, 0 errors");

    // 3. /api/*, Authorization and Supabase are never cached or answered by the worker
    const api = () => page.evaluate(() => fetch("/api/ping").then((r) => r.json()));
    assert.equal((await api()).n, 1);
    assert.equal((await api()).n, 2);
    assert.equal(count("/api/ping"), 2, "both /api/ping calls reached the server");
    const sb = (init) => page.evaluate((i) => fetch("https://abcdefghijklmnopqrst.supabase.co/auth/v1/user", i).then((r) => r.json()), init);
    const a = await sb({ headers: { authorization: "Bearer test-token" } });
    const b = await sb({ headers: { authorization: "Bearer test-token" } });
    const post = await page.evaluate(() => fetch("https://abcdefghijklmnopqrst.supabase.co/auth/v1/token?grant_type=password", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) => r.json()));
    assert.deepEqual([a.n, b.n, post.n], [1, 2, 3], "Supabase GET, GET and POST all reached the network");
    await page.evaluate(() => fetch("/auth/callback?code=abc123&type=recovery").then((r) => r.text()));
    await page.evaluate(() => fetch("/api/ping", { headers: { authorization: "Bearer x" } }));
    const c3 = flat(await cacheMap(page));
    assert.ok(!c3.some((u) => /api|supabase|auth|code=|token/i.test(u)), `no /api, Supabase, auth or code URL in Cache Storage: ${JSON.stringify(c3.filter((u) => /api|supabase|auth|code=/i.test(u)))}`);
    step("3. /api/* x3, Supabase GET x2 + POST (with Authorization) all hit the network; Cache Storage holds no /api, Supabase or ?code= URL");

    // 4. Open-Meteo: network, cache within 5 min, background refresh, stale fallback, 4-day limit, Authorization bypass
    const FC = "https://api.open-meteo.com/v1/forecast?latitude=25.79&longitude=-80.13&hourly=temperature_2m";
    const om = (u) => page.evaluate(async (url) => { const r = await fetch(url); return { status: r.status, src: r.headers.get("x-bd-source"), at: r.headers.get("x-fetched-at"), body: await r.json() }; }, u);
    const seed = (u, ageMs, n) => page.evaluate(async ([url, age, num]) => {
      const c = await caches.open("beachday-forecast-v1");
      await c.put(url, new Response(JSON.stringify({ n: num }), { headers: { "content-type": "application/json", "x-fetched-at": new Date(Date.now() - age).toISOString(), "x-bd-source": "network" } }));
    }, [u, ageMs, n]);
    const first = await om(FC);
    assert.deepEqual([first.src, first.body.n, mock.omHits], ["network", 1, 1]);
    assert.ok(first.at && Math.abs(Date.now() - Date.parse(first.at)) < 10000, "x-fetched-at stamped");
    const second = await om(FC);
    assert.deepEqual([second.src, second.body.n, mock.omHits], ["cache", 1, 1], "within a minute: from cache, no network");
    await seed(FC, 2 * 60 * 1000, 77); // 2 minutes old: answer from cache, refresh in the background
    const swr = await om(FC);
    assert.deepEqual([swr.src, swr.body.n], ["cache", 77]);
    await page.waitForFunction(async () => { const r = await (await caches.open("beachday-forecast-v1")).match("https://api.open-meteo.com/v1/forecast?latitude=25.79&longitude=-80.13&hourly=temperature_2m"); return (await r.json()).n !== 77; }, null, { timeout: 5000 });
    assert.equal(mock.omHits, 2, "background revalidation fetched once");
    await seed(FC, 10 * 60 * 1000, 88); // 10 minutes old: network first
    const old = await om(FC);
    assert.deepEqual([old.src, old.body.n, mock.omHits], ["network", 3, 3]);
    await seed(FC, 10 * 60 * 1000, 99);
    mock.omDown = true;
    const stale = await om(FC);
    assert.deepEqual([stale.src, stale.body.n], ["cache-stale", 99], "offline: last forecast, flagged stale, with its fetch time");
    mock.omDown = false; mock.om500 = true;
    const stale500 = await om(FC);
    assert.deepEqual([stale500.src, stale500.body.n], ["cache-stale", 99], "a 500 never replaces good data");
    mock.om500 = false;
    await seed(FC, 4 * 24 * 60 * 60 * 1000, 55); // 4 days old and offline: not shown
    mock.omDown = true;
    await assert.rejects(om(FC), /Failed to fetch|NetworkError/);
    mock.omDown = false;
    const MR = "https://marine-api.open-meteo.com/v1/marine?latitude=25.79&longitude=-80.13&hourly=wave_height";
    assert.equal((await om(MR)).src, "network");
    assert.equal((await om(MR)).src, "cache");
    const before = mock.omHits;
    const keyed = (u) => page.evaluate((url) => fetch(url, { headers: { authorization: "Bearer x" } }).then((r) => r.json()), u);
    await keyed("https://api.open-meteo.com/v1/forecast?latitude=1&longitude=2");
    await keyed("https://api.open-meteo.com/v1/forecast?latitude=1&longitude=2");
    assert.equal(mock.omHits - before, 2, "requests with Authorization bypass the worker");
    assert.ok(!flat(await cacheMap(page)).some((u) => u.includes("latitude=1&")), "...and are not cached");
    step("4. Open-Meteo: network, cache <5 min (background refresh after 1 min), network-first when older, stale fallback offline and on 500, 4-day cut-off, Authorization bypass");

    // 5. offline navigations. Each one in a fresh tab: Chromium can leave a previous worker-answered navigation in flight when
    //    the next goto starts on the same tab, which made the check flaky for reasons unrelated to the worker.
    await ctx.setOffline(true);
    const visit = async (path) => {
      const t = await ctx.newPage();
      await t.goto(`${server.url}${path}`);
      return t;
    };
    const shellAt = async (path, why) => {
      const t = await visit(path);
      assert.equal(await t.locator("#app").textContent(), "shell", `${why} (${path})`);
      const url = t.url();
      await t.close();
      return url;
    };
    await shellAt("/", "/ offline opens the shell");
    await shellAt("/?source=pwa", "/?source=pwa finds the shell (ignoreSearch)");
    const guideHitsBefore = count("/guide/");
    for (const path of INFO) {
      const t = await visit(path);
      assert.equal(await t.title(), `${path} page`, `${path} (info page) is precached and opens offline`);
      await t.close();
    }
    assert.equal(count("/guide/"), guideHitsBefore, "...without touching the server");
    for (const path of ["/other/", "/console/"]) {
      const t = await visit(path);
      assert.equal(await t.locator("h1").textContent(), "You're offline", `${path} offline shows offline.html`);
      assert.equal(await t.locator("#retry").textContent(), "Try again");
      assert.ok(await t.locator("#retry").isVisible());
      assert.equal(await t.evaluate(() => getComputedStyle(document.body).display), "grid", "offline.css applied");
      await t.close();
    }
    assert.match(await shellAt("/auth/callback?code=abc123", "/auth/* offline gets the exact / shell"), /code=abc123/, "the page keeps its ?code=");
    await assert.rejects(page.evaluate(() => fetch("/api/ping").then((r) => r.text())), /Failed to fetch/);
    const c5 = flat(await cacheMap(page));
    assert.ok(!c5.some((u) => /code=|auth|console|other/.test(u)), "no auth, console or unlisted navigation URL was stored");
    await ctx.setOffline(false);
    step("5. Offline: / and /?source=pwa open the shell; the three info pages open from the precache; /other/ and /console/ show offline.html (styled, Try again); /auth/callback?code=… opens the shell and keeps the code; /api/* fails; no navigation URL stored");

    // 6. online navigations are network first (not served from the cache)
    const g = await ctx.newPage();
    await g.goto(`${server.url}/other/`);
    assert.equal(await g.title(), "other page");
    assert.equal(count("/other/"), 1);
    await g.close();
    step("6. Online, a page that is not precached comes from the network (network first)");

    // 7. update flow: waits, held on request, no silent skipWaiting, applied on user action
    await page.goto(`${server.url}/`);
    await waitControlled(page);
    await page.evaluate(() => { window.__marker = 1; window.__updates = 0; window.__pwa.onUpdateAvailable(() => { window.__updates++; }); window.__pwa.holdUpdatePrompt(true); });
    await buildHarness(COMMIT_B);
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
    await page.waitForFunction(() => window.__pwa.isUpdateAvailable(), null, { timeout: 15000 });
    assert.ok(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()).waiting), "a worker is waiting");
    assert.equal(await page.evaluate(() => window.__updates), 0, "prompt is held (for example on 'Signing you in')");
    assert.equal(await page.evaluate(() => window.__pwa.isUpdateAvailable()), true);
    assert.equal((await swVersion(page)).buildId, "aaaaaaaaaaaa", "old worker still in control: no silent skipWaiting");
    assert.equal(await page.evaluate(() => window.__marker), 1, "no silent reload");
    await page.evaluate(() => window.__pwa.holdUpdatePrompt(false));
    assert.equal(await page.evaluate(() => window.__updates), 1, "released: the update-available event fires");
    const c7 = await cacheMap(page);
    assert.ok(c7["beachday-shell-aaaaaaaaaaaa"] && c7["beachday-shell-bbbbbbbbbbbb"], "old shell stays until the update is applied; new one is precached");
    await Promise.all([page.waitForEvent("load"), page.evaluate(() => window.__pwa.applyUpdate())]);
    await waitControlled(page);
    assert.equal(await page.evaluate(() => window.__marker), undefined, "page reloaded after the tap");
    assert.equal((await swVersion(page)).buildId, "bbbbbbbbbbbb");
    const c8 = await cacheMap(page);
    assert.deepEqual(Object.keys(c8).sort(), ["beachday-forecast-v1", "beachday-shell-bbbbbbbbbbbb"], "activate deleted the old shell cache, kept forecasts");
    step("7. Update: new worker waits; prompt held then released; old worker kept control until applyUpdate(); then reload, v2 active, old shell cache deleted");

    // 8. install prompt capture (Android/Chromium path), simulated event
    const fire = (outcome) => page.evaluate((o) => {
      window.__outcome = o;
      const e = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt: async () => ({ outcome: window.__outcome }) });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    }, outcome);
    assert.equal(await page.evaluate(() => window.__pwa.getInstallState().canPromptInstall), false, "no button before the event");
    assert.equal(await fire("accepted"), true, "default prevented (no mini-infobar)");
    assert.equal(await page.evaluate(() => window.__pwa.getInstallState().canPromptInstall), true);
    assert.equal(await page.evaluate(() => window.__pwa.promptInstall()), "accepted");
    assert.equal(await page.evaluate(() => window.__pwa.getInstallState().canPromptInstall), false, "prompt is single use");
    await fire("dismissed");
    assert.equal(await page.evaluate(() => window.__pwa.promptInstall()), "dismissed");
    await fire("accepted");
    assert.equal(await page.evaluate(() => window.__pwa.getInstallState().canPromptInstall), false, "hidden for 30 days after a dismissal");
    step("8. beforeinstallprompt: captured and prevented; button shows; prompt used once; a dismissal hides the button for 30 days");

    await ctx.close();

    // 9. iPhone hint: once, dismissible, not in standalone
    const ios = await browser.newContext({ userAgent: IPHONE_SAFARI, hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    const ip = await ios.newPage();
    await ip.goto(`${server.url}/`);
    await ip.waitForFunction(() => !!window.__pwa);
    const s1 = await ip.evaluate(() => window.__pwa.getInstallState());
    assert.deepEqual([s1.ios, s1.showIosHint, s1.canPromptInstall], [true, true, false]);
    await ip.evaluate(() => window.__pwa.dismissIosHint());
    await ip.reload();
    await ip.waitForFunction(() => !!window.__pwa);
    assert.equal(await ip.evaluate(() => window.__pwa.getInstallState().showIosHint), false, "dismissed: never shows again");
    const authSt = await ip.evaluate(() => { localStorage.clear(); return window.__pwa.getInstallState().showIosHint; });
    assert.equal(authSt, true);
    await ios.close();
    step("9. iPhone Safari UA: hint shows, dismiss persists across reloads (localStorage bd.ios.hintDismissed)");
  }
  step("OK");
} catch (err) {
  failed = true;
  console.error("FAILED:", err instanceof Error ? err.message : err);
  if (err instanceof Error && err.stack) console.error(err.stack.split("\n").slice(1, 4).join("\n"));
} finally {
  await browser.close();
  await server.close();
  rmSync(tmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
