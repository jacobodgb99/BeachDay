// Rule (docs/security/console-rules.md §5): Functions import only TYPES from src/**.
// src/** is on the console allow-list, so agents can change it. If a Function imported runtime code from src/**, an
// approved agent change would run server-side next to ANTHROPIC_API_KEY, GITHUB_TOKEN and JOB_HMAC_KEY.
// `import type` / `export type` are erased by TypeScript (and by Node's type stripping), so they can't run.
//   node check-imports.ts <repo-root>      (scans <repo-root>/netlify/functions)
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, resolve, dirname, relative, sep } from "node:path";

const SPEC = [
  /\bimport\s+(type\s+)?([^'"`;]*?)\s*from\s*['"]([^'"]+)['"]/g,   // import x from "…", import type {…} from "…"
  /\bexport\s+(type\s+)?([^'"`;]*?)\s*from\s*['"]([^'"]+)['"]/g,   // export {…} from "…"
];
const BARE = [/\bimport\s*['"]([^'"]+)['"]/g, /\bimport\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g, /\brequire\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g];

export function importViolations(root: string): string[] {
  const fnDir = join(root, "netlify", "functions");
  const srcDir = resolve(root, "src") + sep;
  const out: string[] = [];
  if (!existsSync(fnDir)) return out;
  const intoSrc = (file: string, spec: string) =>
    spec.startsWith(".") ? (resolve(dirname(file), spec) + sep).startsWith(srcDir) || resolve(dirname(file), spec) + sep === srcDir
                         : /^\/?src\//.test(spec);
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      if (!/\.(m|c)?[jt]s$/.test(name)) continue;
      const text = readFileSync(p, "utf8");
      for (const re of SPEC) for (const m of text.matchAll(re)) {
        const typeOnly = Boolean(m[1]) || /^\{\s*(type\s+[A-Za-z_$][\w$]*\s*(as\s+[\w$]+\s*)?,?\s*)+\}$/.test(m[2]!.trim());
        if (intoSrc(p, m[3]!) && !typeOnly) out.push(`${relative(root, p)}: runtime import from src/: ${m[3]}`);
      }
      for (const re of BARE) for (const m of text.matchAll(re))
        if (intoSrc(p, m[1]!)) out.push(`${relative(root, p)}: runtime import from src/: ${m[1]}`);
    }
  };
  walk(fnDir);
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const v = importViolations(process.argv[2] ?? ".");
  if (v.length) { console.error("Import boundary FAILED:\n" + v.join("\n")); process.exit(1); }
  console.log("Import boundary passed.");
}
