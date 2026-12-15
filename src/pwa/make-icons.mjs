// Renders the PNG icon set from public/icons/source.svg with Playwright (Chromium screenshots). Owner: Pip.
//   node src/pwa/make-icons.mjs [path/to/source.svg]
// Output: public/icons/{icon-192,icon-512,maskable-512,apple-touch-icon-180,favicon-32}.png and favicon.ico (a PNG inside an ICO).
// The source art keeps everything inside the maskable safe zone (circle radius 40% of the width, web.dev/articles/maskable-icon),
// so the same drawing is used for "any" and "maskable". Needs @playwright/test and a Chromium (the preinstalled one works).
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const out = (name) => fileURLToPath(new URL(`../../public/icons/${name}`, import.meta.url));
const srcPath = process.argv[2] ?? out("source.svg");
const svg = (await readFile(srcPath, "utf8")).replace(/<\?xml[^>]*\?>/, "");
const jobs = [["icon-192.png", 192], ["icon-512.png", 512], ["maskable-512.png", 512], ["apple-touch-icon-180.png", 180], ["favicon-32.png", 32]];

const browser = await chromium.launch();
const png = {};
try {
  for (const [file, size] of jobs) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
    png[file] = await page.screenshot({ type: "png", omitBackground: false });
    await writeFile(out(file), png[file]);
    await page.close();
  }
} finally {
  await browser.close();
}

// favicon.ico: one 32x32 PNG image inside an ICO container (supported by every current browser).
const p = png["favicon-32.png"];
const head = Buffer.alloc(22);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);       // ICONDIR: reserved, type 1 = icon, 1 image
head.writeUInt8(32, 6); head.writeUInt8(32, 7); head.writeUInt8(0, 8); head.writeUInt8(0, 9);
head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12);                                // planes, bits per pixel
head.writeUInt32LE(p.length, 14); head.writeUInt32LE(22, 18);                         // image size, offset
await writeFile(out("favicon.ico"), Buffer.concat([head, p]));
console.log("icons written:", [...jobs.map(([f]) => f), "favicon.ico"].join(", "));
