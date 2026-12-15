// Ward review F-01 (High): every .ts/.js module that the sign-in page (auth/index.html) or the console page
// (console/index.html) can load must be on the console deny-list, otherwise an approved proposal could change code that
// runs on the page that holds the token, the one-time ?code= or the Approve button, and that change would pass checkPath.
//
// How: walk the import graph from each entry's module scripts (static imports, re-exports, dynamic import() with a literal
// string, side-effect imports) and ask netlify/functions/_lib/allowlist.ts checkPath about every reached module. Any
// non-null answer means an agent cannot change the file; null means the file is agent-editable and the test fails.
// JSON and CSS are exempt (data and style, no code). `import type` / `export type` are erased by the build, so they are not
// edges. Fails closed: a relative import that cannot be resolved, or an import() with a non-literal argument, fails the
// test, because the graph would otherwise be silently incomplete.
// Offline, no build, no network. Sources are read from the repo, never executed.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, posix, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkPath } from "../../../netlify/functions/_lib/allowlist.ts";

const ROOT = resolve(import.meta.dirname, "..", "..", "..");

/** Reads a repo-relative file; undefined when it does not exist. Injected so the walker can be tested on an in-memory tree. */
type ReadFile = (repoPath: string) => string | undefined;
const diskRead: ReadFile = (p) => {
  const abs = resolve(ROOT, p);
  return existsSync(abs) && statSync(abs).isFile() ? readFileSync(abs, "utf8") : undefined;
};

const EXEMPT = /\.(json|css)$/i;
const CODE = /\.(ts|mts|cts|js|mjs|cjs|tsx|jsx)$/i;
const TRY = ["", ".ts", ".mts", ".js", ".mjs", "/index.ts", "/index.js"];

function stripComments(src: string): string {
  // Good enough for import scanning: block and line comments. A "//" inside a string literal (https://...) would be cut too,
  // which only ever removes text after it on the same line; imports are on lines of their own start, so guard with a lookbehind.
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
}

interface Scan { specs: string[]; unresolvable: string[] }
function scanImports(source: string): Scan {
  const src = stripComments(source);
  const specs: string[] = [];
  const unresolvable: string[] = [];
  // import x from "a" | import {x} from "a" | import "a" | export {x} from "a" | export * from "a". Skip type-only forms.
  const stat = /(?:^|[;\s}])(import|export)\s+(type\s+)?(?:[\w*${}\s,]*?\s*from\s*)?(["'])([^"'\n]+)\3/g;
  for (const m of src.matchAll(stat)) {
    if (m[1] === "export" && !/from\s*["']/.test(m[0])) continue;
    if (m[2]) continue; // import type / export type
    specs.push(m[4]!);
  }
  // Multi-line `import {\n a,\n b\n} from "x"` is covered by [\w*${}\s,]*? above (it spans newlines). Dynamic import():
  for (const m of src.matchAll(/\bimport\s*\(\s*([^)]*?)\s*\)/g)) {
    const arg = m[1]!;
    const lit = /^(["'])([^"'\n]+)\1$/.exec(arg) ?? /^`([^`$]+)`$/.exec(arg);
    if (lit) specs.push(lit[lit.length - 1]!);
    else unresolvable.push(`import(${arg.slice(0, 40)})`);
  }
  return { specs, unresolvable };
}

function resolveSpec(from: string, spec: string, read: ReadFile): string | "bare" | undefined {
  if (/^(https?:|data:|node:|blob:)/.test(spec)) return "bare";
  let target: string;
  if (spec.startsWith("/")) target = posix.normalize(spec.slice(1)); // Vite: site root = repo root
  else if (spec.startsWith(".")) target = posix.normalize(posix.join(posix.dirname(from), spec));
  else return "bare"; // package from node_modules: not repo code, not editable by a proposal
  for (const ext of TRY) if (read(target + ext) !== undefined) return target + ext;
  return undefined;
}

export function entryScripts(html: string, entry: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<script\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\btype\s*=\s*["']?module/i.test(tag)) continue;
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (src) out.push(resolveSpec(entry, src.startsWith("/") || src.startsWith(".") ? src : `./${src}`, () => "x") as string);
  }
  return out.filter((s) => s !== "bare");
}

export interface Graph { modules: string[]; problems: string[] }
export function walk(entry: string, read: ReadFile): Graph {
  const html = read(entry);
  if (html === undefined) return { modules: [], problems: [`entry missing: ${entry}`] };
  const seen = new Set<string>();
  const problems: string[] = [];
  const queue = entryScripts(html, entry).map((p) => posix.normalize(p.replace(/^\//, "")));
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file) || EXEMPT.test(file)) continue;
    const text = read(file);
    if (text === undefined) { problems.push(`unreadable module: ${file}`); continue; }
    if (!CODE.test(file)) continue;
    seen.add(file);
    const { specs, unresolvable } = scanImports(text);
    for (const u of unresolvable) problems.push(`${file}: dynamic ${u} has a non-literal argument`);
    for (const spec of specs) {
      if (EXEMPT.test(spec.split("?")[0]!)) continue;
      const r = resolveSpec(file, spec.split("?")[0]!, read);
      if (r === undefined) problems.push(`${file}: cannot resolve "${spec}"`);
      else if (r !== "bare") queue.push(r);
    }
  }
  return { modules: [...seen].sort(), problems };
}

const agentEditable = (g: Graph) => g.modules.filter((m) => checkPath(m) === null);
const STUB = "<!-- stub: owner replaces -->";

describe("F-01: every module reachable from the sign-in and console entries is on the deny-list", () => {
  for (const entry of ["auth/index.html", "console/index.html"]) {
    it(`${entry}: no reachable .ts/.js module is agent-editable`, () => {
      const html = diskRead(entry);
      expect(html, `${entry} exists`).toBeDefined();
      const scripts = entryScripts(html!, entry);
      if (scripts.length === 0) {
        // Not built yet: only acceptable while the page is still the owner's stub. Re-checks itself the day a script appears.
        expect(html, `${entry} has no module script and is not marked as a stub`).toContain(STUB);
        return;
      }
      const g = walk(entry, diskRead);
      expect(g.problems, "the graph must be complete").toEqual([]);
      expect(g.modules.length, "the walker reached the entry script").toBeGreaterThan(0);
      expect(agentEditable(g), `reached but NOT denied by checkPath (add to DENY in netlify/functions/_lib/allowlist.ts)`).toEqual([]);
    });
  }

  it("the denied modules really are reached (the walker is not vacuous): the sign-in entry pulls in src/ui/auth/landing.ts", () => {
    const g = walk("auth/index.html", diskRead);
    expect(g.modules).toContain("src/ui/auth/landing.ts");
    expect(g.modules.length).toBeGreaterThan(1);
  });
});

describe("the walker itself (in-memory trees, so the check above provably bites)", () => {
  const tree = (files: Record<string, string>): ReadFile => (p) => files[p];
  const html = (src: string) => `<html><script type="module" src="${src}"></script></html>`;

  it("finds static, side-effect, re-export, multi-line and dynamic imports, extension-less and /index", () => {
    const g = walk("auth/index.html", tree({
      "auth/index.html": html("/src/ui/auth/landing.ts"),
      "src/ui/auth/landing.ts": `import { a } from "../shell";\nimport "../side.ts";\nexport * from "../re.ts";\nimport {\n  b,\n  c,\n} from "../multi.ts";\nconst x = await import("../lazy.ts");\nimport pkg from "some-package";`,
      "src/ui/shell.ts": `import { d } from "./deep/index";`,
      "src/ui/deep/index.ts": "export const d = 1;",
      "src/ui/side.ts": "", "src/ui/re.ts": "", "src/ui/multi.ts": "", "src/ui/lazy.ts": "",
    }));
    expect(g.problems).toEqual([]);
    expect(g.modules).toEqual(["src/ui/auth/landing.ts", "src/ui/deep/index.ts", "src/ui/lazy.ts", "src/ui/multi.ts", "src/ui/re.ts", "src/ui/shell.ts", "src/ui/side.ts"]);
  });

  it("ignores type-only imports, comments and JSON/CSS, but follows what a JS file imports from them", () => {
    const g = walk("auth/index.html", tree({
      "auth/index.html": html("/src/ui/auth/landing.ts"),
      "src/ui/auth/landing.ts": `import type { T } from "../types.ts";\n// import "../commented.ts"\n/* import "../block.ts" */\nimport copy from "../../copy/en.json";\nimport "../style.css";`,
      "src/types.ts": "", "src/copy/en.json": "{}", "src/ui/style.css": "",
    }));
    expect(g.problems).toEqual([]);
    expect(g.modules).toEqual(["src/ui/auth/landing.ts"]);
  });

  it("fails closed: an unresolvable relative import and a computed import() are reported", () => {
    const g = walk("auth/index.html", tree({
      "auth/index.html": html("/src/ui/auth/landing.ts"),
      "src/ui/auth/landing.ts": `import "../missing.ts";\nimport(name);`,
    }));
    expect(g.problems.join("\n")).toMatch(/cannot resolve "..\/missing.ts"/);
    expect(g.problems.join("\n")).toMatch(/non-literal/);
  });

  it("flags an agent-editable module and passes a denied one (checkPath is the judge)", () => {
    const g = walk("auth/index.html", tree({
      "auth/index.html": html("/src/ui/auth/landing.ts"),
      "src/ui/auth/landing.ts": `import "../../score/day.ts";\nimport "../../auth/session.ts";`,
      "src/score/day.ts": "", "src/auth/session.ts": "",
    }));
    expect(g.problems).toEqual([]);
    expect(agentEditable(g)).toEqual(["src/score/day.ts"]); // src/auth/** and src/ui/auth/** are denied; src/score/** is agent-editable by design
  });
});
