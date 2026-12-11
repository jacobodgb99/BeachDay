// netlify/functions/_lib/allowlist.ts: paths agents may change (docs/04-agent-console.md §5.4).
// Checked at proposal time AND again at approve time (OWASP LLM cheat sheet: "enforce permissions at the tool boundary";
// "Re-check authorization for every action at execution time").
import { posix } from "node:path";

const ALLOW = ["src/**", "public/**", "index.html", "console/index.html", "tests/**", "docs/**", "README.md"];
const DENY = ["netlify/**", "netlify.toml", "public/_headers", "public/_redirects", ".claude/**", ".github/**",
  "package.json", "package-lock.json", "pnpm-lock.yaml", "vite.config.*", "tsconfig*.json", "**/.env*", "**/*.pem", "**/*.key", "public/sw.js"];

// Tiny glob: ** = any number of path segments, * = anything except "/".
const toRe = (g: string) => new RegExp("^" + g.split("**/").map(part => part.split("**").map(s =>
  s.split("*").map(x => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")).join(".*")).join("(?:.*/)?") + "$");
const ALLOW_RE = ALLOW.map(toRe), DENY_RE = DENY.map(toRe);

export const LIMITS = { maxFiles: 10, maxBytes: 200 * 1024, maxPath: 200 };
const SECRET_PATTERNS: [string, RegExp][] = [
  ["Anthropic key", /sk-ant-[A-Za-z0-9_-]{10,}/], ["GitHub fine-grained PAT", /github_pat_[A-Za-z0-9_]{20,}/],
  ["GitHub classic token", /gh[pousr]_[A-Za-z0-9]{30,}/], ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

export function checkPath(raw: string): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > LIMITS.maxPath) return "bad path length";
  if (/[\\\0]/.test(raw) || raw.startsWith("/") || /^[a-zA-Z]:/.test(raw)) return "absolute or malformed path";
  if (raw.split("/").some(s => s === ".." || s === ".")) return "dot segments are not allowed";
  const p = posix.normalize(raw);
  if (p !== raw) return "path is not normalised";
  if (DENY_RE.some(r => r.test(p))) return `denied: ${p}`;                     // deny wins over allow
  if (!ALLOW_RE.some(r => r.test(p))) return `not on the allow-list: ${p}`;
  return null;
}

export function checkContent(path: string, content: string): string | null {
  if (Buffer.byteLength(content, "utf8") > LIMITS.maxBytes) return `too large: ${path}`;
  if (content.includes("\0")) return `binary content: ${path}`;
  for (const [name, re] of SECRET_PATTERNS) if (re.test(content)) return `${name} pattern in ${path}`;
  if (path.startsWith("src/") && /process\.env/.test(content)) return `process.env in browser code: ${path}`;
  return null;
}

export function validateProposal(files: { path: string; action: string; content?: string }[]): string[] {
  const errors: string[] = [];
  if (!Array.isArray(files) || files.length === 0 || files.length > LIMITS.maxFiles) errors.push(`1–${LIMITS.maxFiles} files per proposal`);
  for (const f of files ?? []) {
    const e = checkPath(f.path) ?? (f.action !== "delete" ? checkContent(f.path, f.content ?? "") : null);
    if (e) errors.push(e);
  }
  return errors;
}
