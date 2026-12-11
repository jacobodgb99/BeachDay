// Renders the icon set from one SVG with Playwright (pre-installed Chromium). Run once: node make-icons.mjs
import { chromium } from "playwright";
const svg = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect width="100" height="100" fill="#0E7C86"/>
  <g transform="translate(50 50) scale(${pad})"><circle cy="-8" r="16" fill="#FFD166"/>
  <path d="M-34 18 q8.5-8 17 0 t17 0 t17 0 t17 0" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"/></g></svg>`;
// "maskable": keep the art inside the 40%-radius safe zone (web.dev/articles/maskable-icon) → scale 0.8
const jobs = [["icon-192.png", 192, 1], ["icon-512.png", 512, 1], ["icon-512-maskable.png", 512, 0.8], ["apple-touch-icon.png", 180, 1]];
const browser = await chromium.launch();
for (const [file, size, pad] of jobs) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg(pad)}`);
  await page.screenshot({ path: `site/icons/${file}` });
}
await browser.close();
console.log("icons written");
