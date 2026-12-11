// End-to-end test of the service worker in real Chromium (Playwright library, no test runner needed).
// Run: node sw.test.mjs
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright";

let build = "1";
let apiCalls = 0;
const root = new URL("./site/", import.meta.url).pathname;
const server = createServer(async (req, res) => {
  const p = req.url.split("?")[0];
  if (p === "/forecast.json") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ beach: "Miami Beach", label: "Great" }));
  if (p === "/api/agents") { apiCalls++; return res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end("[]"); }
  try {
    let body = await readFile(join(root, p === "/" ? "index.html" : p), "utf8");
    if (p === "/sw.js") body = body.replace("__BUILD__", build);
    const type = p.endsWith(".js") ? "text/javascript" : "text/html";
    res.writeHead(200, { "content-type": type, ...(p === "/sw.js" ? { "cache-control": "no-cache" } : {}) }).end(body);
  } catch { res.writeHead(404).end(); }
}).listen(0);
const base = `http://localhost:${server.address().port}`;

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();

// 1. First visit: worker installs and takes control after a reload.
await page.goto(base);
await page.evaluate(() => navigator.serviceWorker.ready);
await page.reload();
assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller), "page is controlled");
await page.getByRole("status").filter({ hasText: "Miami Beach: Great (last updated" }).waitFor();
console.log("1. installed and controlling; forecast shows its fetch time");

// 2. Offline: shell and last forecast come from the caches.
await context.setOffline(true);
await page.reload();
assert.match(await page.getByRole("status").textContent(), /Miami Beach: Great \(last updated/);
console.log("2. offline reload works from cache");

// 3. /api/* is network only: offline it fails, and nothing is stored.
const apiOffline = await page.evaluate(() => fetch("/api/agents").then(() => "ok", () => "failed"));
assert.equal(apiOffline, "failed");
await context.setOffline(false);
await page.evaluate(() => fetch("/api/agents"));
const cachedApi = await page.evaluate(async () => {
  for (const name of await caches.keys()) if (await (await caches.open(name)).match("/api/agents")) return name;
  return null;
});
assert.equal(cachedApi, null);
assert.equal(apiCalls, 1);
console.log("3. /api/* never cached");

// 4. Deploy a new build → update prompt → Reload → new worker controls, old shell cache deleted.
build = "2";
await page.evaluate(() => window.__reg.update());
await page.getByRole("alert").filter({ hasText: "A new version of Beach Day is available." }).waitFor();
console.log("4a. update prompt shown (new worker waiting)");
await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Reload" }).click()]);
await page.waitForFunction(async () => (await caches.keys()).includes("shell-2") && !(await caches.keys()).includes("shell-1"));
console.log("4b. after Reload: caches =", JSON.stringify(await page.evaluate(() => caches.keys())));

await browser.close();
server.close();
console.log("OK");
