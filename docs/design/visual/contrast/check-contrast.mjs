// Contrast check for src/ui/tokens.css. Owner: Sable. No dependencies.
//   node docs/design/visual/contrast/check-contrast.mjs [path/to/tokens.css] [path/to/pairs.json]
//   VERBOSE=1 prints every ratio. Exit code 1 if any pair fails.
//
// Derived from knowledge/ui-designer-apple-liquid-glass/examples/01-tokens-contrast-check/check-contrast.mjs
// (that one was run on 2026-12-11). Changes: reads the pairs file from argv, and checks seven appearance modes:
//   light, dark, light+more, dark+more           (OS settings; prefers-contrast: more)
//   sun/light, sun/dark, sun/dark+more           (html[data-appearance="sun"] on top of each OS setting)
// The sun block must declare every token the dark blocks declare, otherwise a dark value leaks through; the three
// sun modes prove that. WCAG 2.2 relative luminance and ratio: https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum
//
// Parser limits: tokens must sit in a top-level `:root {` (at column 0), in `@media (...) { :root { ... } }`
// (exactly one :root rule inside), or in `:root[data-appearance="sun"] {`. Values are #rrggbb or rgb(r g b / a).
import { readFileSync } from "node:fs";
import { join } from "node:path";

const dir = import.meta.dirname;
const cssPath = process.argv[2] ?? join(dir, "..", "..", "..", "..", "src", "ui", "tokens.css");
const pairsPath = process.argv[3] ?? join(dir, "pairs.json");
const css = readFileSync(cssPath, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const { pairs } = JSON.parse(readFileSync(pairsPath, "utf8"));

const decls = (body) => Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const blocks = [];
for (const m of css.matchAll(/@media\s*([^{]+)\{\s*:root\s*\{([^}]*)\}\s*\}/g)) blocks.push({ at: m.index, kind: "media", q: m[1].trim(), vars: decls(m[2]) });
for (const m of css.matchAll(/(?:^|\n):root\s*\{([^}]*)\}/g)) blocks.push({ at: m.index, kind: "base", q: "", vars: decls(m[1]) });
for (const m of css.matchAll(/(?:^|\n):root\[data-appearance="sun"\]\s*\{([^}]*)\}/g)) blocks.push({ at: m.index, kind: "sun", q: "", vars: decls(m[1]) });
blocks.sort((a, b) => a.at - b.at);

function tokensFor(mode) {
  const t = {};
  for (const b of blocks) {
    if (b.kind === "sun") continue;                       // applied last
    if (b.q.includes("prefers-reduced")) continue;        // motion and transparency: not colour
    if (b.q.includes("prefers-color-scheme: dark") && !mode.dark) continue;
    if (b.q.includes("prefers-contrast: more") && !mode.more) continue;
    Object.assign(t, b.vars);
  }
  if (mode.sun) for (const b of blocks) if (b.kind === "sun") Object.assign(t, b.vars);
  return t;
}

function parse(v, t, depth = 0) {
  if (v === undefined) throw new Error("undefined token (not declared in this mode)");
  const ref = v.match(/^var\((--[\w-]+)\)$/);
  if (ref) { if (depth > 5) throw new Error("var loop"); return parse(t[ref[1]], t, depth + 1); }
  let m = v.match(/^#([0-9a-f]{6})$/i);
  if (m) return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4), 16), a: 1 };
  m = v.match(/^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+))?\s*\)$/);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
  throw new Error(`unsupported colour: ${v}`);
}
const over = (top, back) => ({
  r: top.r * top.a + back.r * (1 - top.a), g: top.g * top.a + back.g * (1 - top.a), b: top.b * top.a + back.b * (1 - top.a), a: 1,
});
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const L = ({ r, g, b }) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// self-test before trusting anything
const k = (h) => parse(h, {});
const near = (x, y) => Math.abs(x - y) < 0.01;
if (!near(ratio(k("#000000"), k("#ffffff")), 21) || !near(ratio(k("#777777"), k("#ffffff")), 4.48)) throw new Error("contrast math self-test failed");

const modes = [
  { name: "light", dark: false, more: false, sun: false },
  { name: "dark", dark: true, more: false, sun: false },
  { name: "light+more", dark: false, more: true, sun: false },
  { name: "dark+more", dark: true, more: true, sun: false },
  { name: "sun/light", dark: false, more: false, sun: true },
  { name: "sun/dark", dark: true, more: false, sun: true },
  { name: "sun/dark+more", dark: true, more: true, sun: true },
];
let failures = 0, checks = 0;
for (const mode of modes) {
  const t = tokensFor(mode);
  for (const p of pairs) {
    let fg, bgRaw;
    try { fg = parse(t[p.fg], t); bgRaw = parse(t[p.bg], t); }
    catch (e) { failures++; checks++; console.log(`FAIL ${mode.name.padEnd(13)} ${p.fg} on ${p.bg}: ${e.message}`); continue; }
    const backdrops = bgRaw.a < 1 ? (p.over ?? ["#ffffff", "#000000"]) : [null];
    for (const bd of backdrops) {
      const back = bd ? (bd.startsWith("--") ? parse(t[bd], t) : k(bd)) : null;   // "over" takes hex or a token name
      const bg = bd ? over(bgRaw, back) : bgRaw;
      const f = fg.a < 1 ? over(fg, bg) : fg;
      const r = ratio(f, bg); checks++;
      const label = `${mode.name.padEnd(13)} ${p.fg} on ${p.bg}${bd ? ` over ${bd}` : ""}`;
      if (r + 1e-9 < p.min) { failures++; console.log(`FAIL ${label}: ${r.toFixed(2)} < ${p.min}`); }
      else if (process.env.VERBOSE) console.log(`ok   ${label}: ${r.toFixed(2)}`);
    }
  }
}
console.log(`${checks} checks, ${failures} failures`);
process.exit(failures ? 1 : 0);
