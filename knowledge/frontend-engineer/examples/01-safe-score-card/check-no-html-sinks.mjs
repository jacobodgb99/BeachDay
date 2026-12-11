// CI guard: fail if any source file uses an HTML injection sink. Usage: node check-no-html-sinks.mjs <dir|file>...
import { readFileSync, statSync, readdirSync } from "node:fs";
import { join, extname } from "node:path";
const SINKS = /\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(|document\.write(ln)?\s*\(|\.setHTMLUnsafe\s*\(|createContextualFragment\s*\(/;
const exts = new Set([".js", ".mjs", ".ts", ".mts", ".tsx", ".jsx", ".html"]);
const files = [];
const walk = (p) => statSync(p).isDirectory()
  ? readdirSync(p).filter((n) => n !== "node_modules" && !n.startsWith(".")).forEach((n) => walk(join(p, n)))
  : exts.has(extname(p)) && files.push(p);
process.argv.slice(2).forEach(walk);
let bad = 0;
for (const f of files) readFileSync(f, "utf8").split("\n").forEach((line, i) => {
  if (SINKS.test(line) && !line.includes("check-no-html-sinks: allow")) { bad++; console.log(`${f}:${i + 1}: ${line.trim()}`); }
});
console.log(`${files.length} files scanned, ${bad} HTML sink(s)`);
process.exit(bad ? 1 : 0);
