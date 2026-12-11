// Checks the manifest two ways:
// 1. Against MDN's "Required manifest members" list (plus real PNG sizes), without a browser.
// 2. With Chromium's own manifest parser via the DevTools Protocol (Page.getAppManifest), served from
//    localhost (a secure context). Parser errors (bad JSON, wrong types, unknown display values) fail the check.
// Note: Page.getInstallabilityErrors returned [] in headless Chromium 1.63 even for a manifest with no icons
// or display "browser", so it is NOT used as evidence. Check installability by hand in DevTools → Application.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const root = new URL("./site/", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => {
  const path = join(root, req.url === "/" ? "index.html" : req.url.split("?")[0]);
  try { res.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" }).end(await readFile(path)); }
  catch { res.writeHead(404).end(); }
}).listen(0);
const base = `http://localhost:${server.address().port}`;

// 1. Static check (MDN required members + PNG sizes read from the IHDR chunk)
const m = JSON.parse(await readFile(join(root, "manifest.webmanifest"), "utf8"));
assert.ok(m.name || m.short_name, "name or short_name");
assert.ok(m.start_url, "start_url");
assert.ok(["fullscreen", "standalone", "minimal-ui", "window-controls-overlay"].includes(m.display), "display");
assert.ok(!m.prefer_related_applications, "prefer_related_applications must be false or absent");
const pngSize = (buf) => [buf.readUInt32BE(16), buf.readUInt32BE(20)].join("x");
for (const icon of m.icons) assert.equal(pngSize(await readFile(join(root, icon.src))), icon.sizes, icon.src);
for (const s of ["192x192", "512x512"]) assert.ok(m.icons.some(i => i.sizes === s && (i.purpose ?? "any").includes("any")), `${s} any icon`);
assert.ok(m.icons.some(i => i.purpose === "maskable"), "separate maskable icon");
assert.ok(m.short_name.length <= 12, "short_name fits under the icon");
console.log("static manifest check: OK");

// 2. Ask Chromium's manifest parser
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(base);
await page.evaluate(() => navigator.serviceWorker.ready);
const cdp = await page.context().newCDPSession(page);
const { url, errors, manifest } = await cdp.send("Page.getAppManifest");
console.log("Chromium parsed", url, "→ display:", manifest.display, "icons:", manifest.icons.length, "errors:", JSON.stringify(errors));
assert.deepEqual(errors, [], "Chromium manifest parser errors");
assert.equal(manifest.display, "kStandalone");
assert.equal(manifest.icons.length, 3);
await browser.close();
server.close();
console.log("OK");
