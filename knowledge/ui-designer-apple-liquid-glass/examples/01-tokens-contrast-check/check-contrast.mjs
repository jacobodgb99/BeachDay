// Checks every token pair in pairs.json in four modes: light, dark, light+more contrast,
// dark+more contrast. WCAG 2.2 relative luminance and contrast ratio:
// https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum
// Exit code 1 if any pair fails. No dependencies.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const dir = import.meta.dirname;
const css = readFileSync(process.argv[2] ?? join(dir, "tokens.css"), "utf8");
const { pairs } = JSON.parse(readFileSync(join(dir, "pairs.json"), "utf8"));

// --- tiny parser for our token file: top-level :root plus @media (...) { :root { ... } } blocks
function blocks(src) {
  const out = [];
  const re = /(@media\s*([^{]+))?\{\s*:root\s*\{([^}]*)\}\s*\}|^:root\s*\{([^}]*)\}/gm;
  for (const m of src.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(re)) {
    out.push({ media: (m[2] ?? "").trim(), body: m[3] ?? m[4] });
  }
  return out;
}
const decls = (body) => Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
function tokensFor(mode) {
  const t = {};
  for (const b of blocks(css)) {
    const q = b.media;
    const ok = q === "" ||
      (q.includes("prefers-color-scheme: dark") ? mode.dark : true) &&
      (q.includes("prefers-contrast: more") ? mode.more : true) &&
      !q.includes("prefers-reduced-motion");
    if (ok && (q === "" || q.includes("prefers-color-scheme") || q.includes("prefers-contrast"))) Object.assign(t, decls(b.body));
  }
  return t;
}

// --- colors
function parse(v, t, depth = 0) {
  const ref = v.match(/^var\((--[\w-]+)\)$/);
  if (ref) { if (depth > 5) throw new Error("var loop"); return parse(t[ref[1]], t, depth + 1); }
  let m = v.match(/^#([0-9a-f]{6})$/i);
  if (m) return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4), 16), a: 1 };
  m = v.match(/^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+))?\s*\)$/);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
  throw new Error(`unsupported color: ${v}`);
}
const over = (top, back) => ({
  r: top.r * top.a + back.r * (1 - top.a), g: top.g * top.a + back.g * (1 - top.a), b: top.b * top.a + back.b * (1 - top.a), a: 1,
});
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const L = ({ r, g, b }) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export const ratio = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// Self-test against known values before trusting the results.
const k = (h) => parse(h, {});
const near = (x, y) => Math.abs(x - y) < 0.01;
if (!near(ratio(k("#000000"), k("#ffffff")), 21) || !near(ratio(k("#777777"), k("#ffffff")), 4.48))
  throw new Error("contrast math self-test failed");

const modes = [
  { name: "light", dark: false, more: false }, { name: "dark", dark: true, more: false },
  { name: "light+more", dark: false, more: true }, { name: "dark+more", dark: true, more: true },
];
let failures = 0, checks = 0;
for (const mode of modes) {
  const t = tokensFor(mode);
  for (const p of pairs) {
    const fg = parse(t[p.fg], t);
    const bgRaw = parse(t[p.bg], t);
    const backdrops = bgRaw.a < 1 ? (p.over ?? ["#ffffff", "#000000"]) : [null];
    if (bgRaw.a < 1 && !p.over) console.warn(`warn: ${p.bg} is translucent; checking over white and black`);
    for (const bd of backdrops) {
      const bg = bd ? over(bgRaw, k(bd)) : bgRaw;
      const r = ratio(fg, bg); checks++;
      const label = `${mode.name.padEnd(10)} ${p.fg} on ${p.bg}${bd ? ` over ${bd}` : ""}`;
      if (r + 1e-9 < p.min) { failures++; console.log(`FAIL ${label}: ${r.toFixed(2)} < ${p.min}`); }
      else if (process.env.VERBOSE) console.log(`ok   ${label}: ${r.toFixed(2)}`);
    }
  }
}
console.log(`${checks} checks, ${failures} failures`);
process.exit(failures ? 1 : 0);
