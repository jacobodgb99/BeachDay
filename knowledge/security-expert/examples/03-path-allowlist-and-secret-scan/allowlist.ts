// netlify/functions/_lib/allowlist.ts: paths agents may change (docs/security/console-rules.md §3, docs/04-agent-console.md §5.4).
// Checked at proposal time AND again at approve time (OWASP LLM cheat sheet: "enforce permissions at the tool boundary";
// "Re-check authorization for every action at execution time").
// Supabase Auth (D-007, Accepted 2026-12-14): the DENY list also covers the auth code, the auth pages, the migrations and the security docs.
import { posix } from "node:path";

export const ALLOW = ["src/**", "public/**", "index.html", "tests/**", "docs/**", "README.md"];
export const DENY = [
  // server, build and config: run with secrets or set headers
  "netlify/**", "netlify.toml", "public/_headers", "public/_redirects", ".claude/**", ".github/**",
  "package.json", "package-lock.json", "pnpm-lock.yaml", "vite.config.*", "tsconfig*.json",
  "**/.env*", "**/*.pem", "**/*.key", "public/sw.js",
  // the console itself: an agent must not change the screen that shows its own diff or the Approve button
  "console/**", "src/console/**",
  // install and update code: a bad service worker persists on users' phones
  "src/pwa/**",
  // sign-in code and pages, which hold tokens, PKCE verifiers and one-time codes (D-007). auth/** is the Vite entry for the
  // /auth/ pages (auth/index.html); public/auth/** is any static file served under /auth/ (review D5)
  "src/auth/**", "auth/**", "public/auth/**", "supabase/**",
  // the guard's contract: type-only for Functions, but loosening it would weaken compile-time checks on the guard
  "src/types/auth.ts",
  // the rules themselves
  "docs/decisions.md", "docs/security/**", "tests/security/**",
];

// Tiny glob: ** = any number of path segments, * = anything except "/".
const toRe = (g: string) => new RegExp("^" + g.split("**/").map(part => part.split("**").map(s =>
  s.split("*").map(x => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")).join(".*")).join("(?:.*/)?") + "$");
const ALLOW_RE = ALLOW.map(toRe), DENY_RE = DENY.map(toRe);

export const LIMITS = { maxFiles: 10, maxBytes: 200 * 1024, maxPath: 200 };

// A JWT whose payload says "role":"service_role" (legacy Supabase key that bypasses RLS). The anon JWT is public by design.
const JWT_RE = /eyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
export function hasServiceRoleJwt(text: string): boolean {
  for (const m of text.matchAll(JWT_RE)) {
    try {
      if (JSON.parse(Buffer.from(m[0].split(".")[1]!, "base64url").toString("utf8"))?.role === "service_role") return true;
    } catch { /* not a JWT after all */ }
  }
  return false;
}

export const SECRET_PATTERNS: [string, RegExp][] = [
  ["Anthropic key", /sk-ant-[A-Za-z0-9_-]{10,}/], ["GitHub fine-grained PAT", /github_pat_[A-Za-z0-9_]{20,}/],
  ["GitHub classic token", /gh[pousr]_[A-Za-z0-9]{30,}/], ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["Supabase secret key", /sb_secret_[A-Za-z0-9_-]{10,}/],
];

// Supabase keeps the session in localStorage under sb-<ref>-auth-token (and the PKCE verifier under ...-code-verifier).
// Only src/auth/** (deny-listed) may touch them, so any allowed file that names them is rejected outright.
const SESSION_STORAGE_KEY = /sb-[a-z0-9]+-auth-token|auth-token-code-verifier/i;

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
  if (hasServiceRoleJwt(content)) return `service_role JWT in ${path}`;
  if (path.startsWith("src/") && /process\.env/.test(content)) return `process.env in browser code: ${path}`;
  if (SESSION_STORAGE_KEY.test(content)) return `Supabase session storage key outside src/auth: ${path}`;
  return null;
}

export function validateProposal(files: { path: string; action: string; content?: string }[]): string[] {
  const errors: string[] = [];
  if (!Array.isArray(files) || files.length === 0 || files.length > LIMITS.maxFiles) errors.push(`1–${LIMITS.maxFiles} files per proposal`);
  for (const f of files ?? []) {
    if (!["create", "update", "delete"].includes(f.action)) { errors.push(`bad action for ${String(f.path)}`); continue; }
    const e = checkPath(f.path) ?? (f.action !== "delete" ? checkContent(f.path, f.content ?? "") : null);
    if (e) errors.push(e);
  }
  return errors;
}

// Red flags do not block: the review screen shows them as a "touches sensitive APIs" badge and the Approve
// confirmation names them (llm-agent-security skill: "Red flags in a proposal"). Tokens now live in localStorage on the
// same origin as every allowed file, so storage access and navigation to other hosts deserve a second look.
const RED_FLAGS: [string, RegExp][] = [
  ["reads browser storage", /\b(localStorage|sessionStorage|indexedDB)\b/],
  ["reads cookies", /document\.cookie/],
  ["mentions Supabase", /supabase/i],
  ["dynamic code", /\beval\s*\(|new\s+Function\s*\(|setTimeout\s*\(\s*["'`]/],
  ["navigates or sends data", /\blocation\s*(\.href)?\s*=|location\.(assign|replace)\s*\(|window\.open\s*\(|sendBeacon\s*\(/],
  ["new script, frame or worker", /<script\b|<iframe\b|importScripts\s*\(|new\s+(Shared)?Worker\s*\(/i],
  ["absolute URL in code", /["'`]https?:\/\/(?!api\.open-meteo\.com|marine-api\.open-meteo\.com|forecast\.weather\.gov|www\.weather\.gov)[^"'`\s]+/],
];

export function redFlags(files: { path: string; action: string; content?: string }[]): string[] {
  const out: string[] = [];
  for (const f of files) {
    if (f.action === "delete" || !/\.(m?[jt]sx?|html|svg|json|webmanifest)$/.test(f.path)) continue;
    for (const [label, re] of RED_FLAGS) if (re.test(f.content ?? "")) out.push(`${f.path}: ${label}`);
  }
  return out;
}
