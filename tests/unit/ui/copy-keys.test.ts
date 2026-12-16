// Every copy key the screens use exists in Wren's decks, and no screen writes HTML (D-002 and the safe-rendering rule).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..", "..", "..");
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : /\.(ts|css)$/.test(p) ? [p] : [];
});
const files = walk(join(ROOT, "src", "ui")).concat(join(ROOT, "src", "main.ts"));
const deck = (name: string): Record<string, unknown> => JSON.parse(readFileSync(join(ROOT, "src", "copy", name), "utf8")) as Record<string, unknown>;
const decks = { t: [deck("en.json")], ta: [deck("auth.en.json")], tp: [deck("pages.en.json")], lp: [deck("pages.en.json")] };

describe("copy keys", () => {
  it("every literal t()/ta()/tp()/lp() key exists in a deck", () => {
    const missing: string[] = [];
    for (const file of files.filter((f) => f.endsWith(".ts"))) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/\b(t|ta|tp|lp)\(\s*"([A-Za-z0-9_.]+)"/g)) {
        const [, fn, key] = m as unknown as [string, "t" | "ta" | "tp" | "lp", string];
        const ok = decks[fn].some((d) => key in d);
        if (!ok) missing.push(`${file.replace(ROOT, "")}: ${fn}("${key}")`);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe("safe rendering", () => {
  it("no HTML sinks in src/ui or src/main.ts", () => {
    const bad: string[] = [];
    for (const file of files.filter((f) => f.endsWith(".ts"))) {
      const src = readFileSync(file, "utf8");
      if (/\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write\(/.test(src)) bad.push(file.replace(ROOT, ""));
    }
    expect(bad).toEqual([]);
  });

  it("no inline styles are set from script (CSP style-src 'self')", () => {
    const bad = files.filter((f) => f.endsWith(".ts")).filter((f) => /setAttribute\(\s*["']style["']|\.style\.cssText|\.style\.[a-zA-Z]+\s*=/.test(readFileSync(f, "utf8")));
    expect(bad.map((f) => f.replace(ROOT, ""))).toEqual([]);
  });

  it("no raw hex colours in component CSS (tokens only)", () => {
    const bad = files.filter((f) => f.endsWith(".css") && !f.endsWith("tokens.css")).filter((f) => /#[0-9a-fA-F]{3,8}\b/.test(readFileSync(f, "utf8")));
    expect(bad.map((f) => f.replace(ROOT, ""))).toEqual([]);
  });
});
