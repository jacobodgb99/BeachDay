// netlify/functions/_lib/allowlist.ts: the paths and content agents may propose (console rules §3, doc 04 §5.4).
// Owner: security-expert (Ward). Authoritative: docs/security/console-rules.md §3 describes this file; if they differ, raise it.
//
// ─── API (Otto codes against this) ────────────────────────────────────────────────────────────────────────────────
//
//   validateProposalFiles(files: unknown): AllowlistResult
//     { ok: boolean; violations: { path, code }[]; redFlags: { path, kind }[] }
//
//   - Call it at proposal time (`propose_change` tool, before the proposal is stored) AND again at Approve check #11
//     on the record just read from Blobs (console rules §1). Never trust an earlier result, a stored flag or the browser.
//   - `files` is untrusted (model output, or a Blobs record that may have been tampered with), so it is typed `unknown`.
//     Expected shape: ProposedFile[] or ProposalFile[] from src/types/console.ts, i.e. objects with exactly
//     `path`, `action` ("create" | "update" | "delete"), `content` (string, required for create/update, absent for
//     delete) and optionally `oldContent` (string, the file at baseSha; never committed, never scanned). Any other key,
//     a non-object or a non-array is a violation.
//   - `ok` is true only when `violations` is empty. On `ok: false` the caller refuses: the tool returns the codes to the
//     model; Approve answers 422 `proposal_invalid` and writes nothing to the proposal. The codes never go to the
//     browser (the HTTP body is only `proposal_invalid`), and each `path` is sanitised so it is safe to log.
//   - `redFlags` never block. Store them on the proposal and show them (badge + named in the Approve confirmation).
//     Pass `oldContent` (ProposalFile) to get "new" semantics for `new_script` and `external_host`: only tags or hosts
//     that the old file didn't have count. Without `oldContent` every match counts.
//   - Pure: no I/O, no env, no clock. Cost is linear in the input (≤ 10 files × 200 KB, checked before any scan).
//
// ─── Rules, in the order they are checked ──────────────────────────────────────────────────────────────────────────
//   1. Shape: an array of 1–10 plain objects; allowed keys only; action create | update | delete.
//   2. Path (checkPath): string, 1–200 chars, ASCII letters, digits, ".", "_", "-" and "/" only (so no %-encoding,
//      spaces, Unicode look-alikes, ":", "~", "\" or control characters); relative; no "." or ".." segment, no empty
//      segment or trailing "/"; no segment ending in "." and no Windows device name (both alias other files on
//      Windows checkouts). A path that is a folder holding a denied path ("src/auth", "src/types") is denied too, since
//      a tree entry there would replace or delete the whole folder. Then DENY (matched case-insensitively, so `Src/Auth/x.ts` and `.GIT/config` are still
//      denied on case-insensitive checkouts) wins over ALLOW (case-sensitive). No path twice (ignoring case), and no
//      path that is a directory of another one in the same proposal.
//   3. Content (checkContent), create/update only: ≤ 200 KB UTF-8; text only (no NUL or other control characters
//      except tab, LF, CR, FF; no lone surrogates); no Trojan-Source bidi controls or invisible characters (they make
//      the reviewed diff differ from what runs); no secret (sk-ant-, github_pat_, gh[pousr]_, private keys,
//      sb_secret_, any JWT whose payload says service_role); no process.env / Netlify.env in browser code
//      (src/**, public/**, index.html); never the Supabase session storage key (sb-<ref>-auth-token,
//      …-code-verifier), which only src/auth/** (deny-listed) may name.
//   4. Red flags (findRedFlags), every created/updated file except .md/.txt: safety_copy (a line naming D-002 safety
//      wording or the NWS link was added, removed or changed; also a delete of such a file when oldContent is given),
//      runs_locally (tests/** code, Node/runtime APIs, persistent registrations), then RED_FLAG_RULES (storage,
//      supabase, navigation, dynamic_code, new_script) and external_host. Order in the result: that order.
//
// Why each DENY entry exists: console rules §3. Sources: OWASP LLM Prompt Injection Prevention Cheat Sheet ("enforce
// permissions at the tool boundary", "Re-check authorization for every action at execution time"),
// https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html; Trojan Source
// (CVE-2021-42574), https://trojansource.codes/. Ported from knowledge/security-expert/examples/03 and hardened.
//
// Functions import only TYPES from src/** (console rules §5): the import below is `import type`.
import type { RedFlag, RedFlagKind } from "../../../src/types/console.ts";

// ─── Lists ────────────────────────────────────────────────────────────────────────────────────────────────────────

export const ALLOW: readonly string[] = ["src/**", "public/**", "index.html", "tests/**", "docs/**", "README.md"];

export const DENY: readonly string[] = [
  // Server, build and tool config: runs with every env var visible (D-004 Free: no scopes) or sets headers.
  "netlify/**", "**/netlify.toml", "**/_headers", "**/_redirects", ".claude/**", ".github/**",
  "**/package.json", "**/package-lock.json", "**/pnpm-lock.yaml", "**/yarn.lock", "**/.npmrc", "**/.nvmrc",
  "**/vite.config.*", "**/vitest.config.*", "**/vitest.workspace.*", "**/playwright.config.*", "**/postcss.config.*",
  "**/tsconfig*.json", "scripts/**",
  // Git and editor metadata: .gitattributes/.gitmodules change how git treats files; editor tasks can auto-run.
  "**/.git", "**/.git/**", "**/.gitattributes", "**/.gitmodules", "**/.vscode/**", "**/.idea/**", "**/.husky/**",
  "**/.devcontainer/**",
  // Secrets and key material by name (the content scan also looks inside).
  "**/.env*", "**/*.pem", "**/*.key", "**/*.p12", "**/*.pfx", "**/id_rsa*", "**/id_ed25519*", "**/.netrc",
  // Install and update: a bad service worker or manifest persists on users' phones.
  "public/sw.js", "src/pwa/**", "public/manifest.webmanifest",
  // public/** is copied to the site root, so these would shadow the console, the /auth/ pages or /api/, or claim the
  // domain for another app (Android App Links / iOS universal links would hand /auth/callback?code= to that app).
  "public/console/**", "public/console.*", "public/auth/**", "public/auth.*", "public/api/**", "public/.well-known/**",
  // The console itself: an agent must not change the screen that shows its own diff, or the Approve button.
  "console/**", "src/console/**",
  // Sign-in code and pages (tokens, PKCE verifiers, one-time codes), migrations and RLS (D-007). auth/** is the Vite
  // entry for the /auth/ pages (review D5).
  "src/auth/**", "auth/**", "supabase/**",
  // The sign-in screens: auth/index.html loads src/ui/auth/landing.ts, which handles ?code=, token_hash and the
  // recovery session (wave-3 review F-01).
  "src/ui/auth/**",
  // Every JS/TS module (and image asset) reachable from auth/index.html or console/index.html (orchestrator decision on
  // F-01, 2026-12-15; graph computed by an import walk). Tess's CI graph test fails if the graph grows; since F-10 it walks
  // CSS and JSON too. en.json (the shared deck) stays agent-editable: a recorded residual, see console rules §3.
  "src/ui/appearance.ts", "src/ui/copy-pending.ts", "src/ui/copy.ts", "src/ui/dom.ts", "src/ui/links.ts", "src/ui/sheet.ts",
  "src/ui/shell.ts", "src/ui/assets/icons.svg", "src/ui/assets/google-g.svg",
  // The style and copy that decide how the console shows red flags, diffs and the Approve wording, and what the /auth/
  // pages say (review F-10, orchestrator decision 2026-12-16): CSS can hide a flag or a diff row, copy can relabel one.
  // Sable (tokens.css) and Wren (the two decks) change these through git only.
  "src/ui/tokens.css", "src/copy/console.en.json", "src/copy/auth.en.json",
  // The contracts Functions compile against: loosening them weakens the compile-time checks on the guard and routes.
  "src/types/auth.ts", "src/types/console.ts",
  // The rules and the tests that enforce them.
  "docs/decisions.md", "docs/security/**", "tests/security/**", "tests/unit/security/**", "tests/auth/**",
];

export const LIMITS = { minFiles: 1, maxFiles: 10, maxBytes: 200 * 1024, maxPath: 200 } as const;

/** Hosts that are not a red flag (the app's own data sources, plus the SVG/XML namespace host). */
export const KNOWN_HOSTS: readonly string[] = [
  "api.open-meteo.com", "marine-api.open-meteo.com", "geocoding-api.open-meteo.com", "open-meteo.com", "www.open-meteo.com",
  "weather.gov", "www.w3.org",
];
const KNOWN_HOST_SUFFIXES: readonly string[] = [".weather.gov"]; // forecast.weather.gov, www.weather.gov, …

// ─── Types ────────────────────────────────────────────────────────────────────────────────────────────────────────

export type AllowlistViolationCode =
  // shape
  | "not_a_list" | "too_few_files" | "too_many_files" | "bad_file" | "bad_action" | "content_missing" | "content_on_delete"
  // path
  | "path_empty" | "path_too_long" | "path_control_char" | "path_backslash" | "path_encoded" | "path_absolute"
  | "path_drive_letter" | "path_bad_chars" | "path_dot_segment" | "path_not_normalised" | "path_reserved_name"
  | "path_denied" | "path_not_allowed" | "path_duplicate" | "path_conflict"
  // content
  | "too_large" | "binary_content" | "invalid_unicode" | "hidden_text"
  | "secret_anthropic_key" | "secret_github_token" | "secret_private_key" | "secret_supabase_secret_key"
  | "secret_service_role_jwt" | "env_in_browser_code" | "session_storage_key";

export interface AllowlistViolation {
  readonly path: string; // sanitised: ≤ 200 printable ASCII chars; "" when the violation is about the whole list
  readonly code: AllowlistViolationCode;
}

export interface AllowlistResult {
  readonly ok: boolean;
  readonly violations: readonly AllowlistViolation[];
  readonly redFlags: readonly RedFlag[];
}

// ─── Glob matching ────────────────────────────────────────────────────────────────────────────────────────────────
// Tiny glob: "**/" = zero or more leading directories, "**" = anything (including "/"), "*" = anything except "/".

const escapeRe = (s: string): string => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
const globToRe = (glob: string, flags: string): RegExp =>
  new RegExp("^" + glob.split("**/").map(part => part.split("**").map(seg =>
    seg.split("*").map(escapeRe).join("[^/]*")).join(".*")).join("(?:.*/)?") + "$", flags);

const ALLOW_RE: readonly RegExp[] = ALLOW.map(g => globToRe(g, ""));
const DENY_RE: readonly RegExp[] = DENY.map(g => globToRe(g, "i")); // case-insensitive: deny wins on any casing
// The literal directory part of each DENY glob (before the first "*"), lower-cased: "src/types/auth.ts" → "src/types/".
const DENY_LITERAL_PREFIXES: readonly string[] = DENY.map(g => g.split("*")[0]!.toLowerCase());

/**
 * True when `path` is denied itself, or could be a FOLDER that holds a denied path (Juno, wave 3). A git tree entry for
 * "src/auth" (delete, or a create that replaces the folder with a file) would remove everything under it, so a path is
 * denied when a DENY glob matches something inside it ("src/auth" + "/x" matches "src/auth/**") or a DENY glob's
 * literal part lies below it ("src/types" holds "src/types/auth.ts"; "tests/unit" holds "tests/unit/security/**").
 */
function isDenied(path: string): boolean {
  const lower = path.toLowerCase();
  return DENY_RE.some(re => re.test(path) || re.test(`${path}/x`)) ||
    DENY_LITERAL_PREFIXES.some(prefix => prefix.startsWith(`${lower}/`));
}

// ─── Paths ────────────────────────────────────────────────────────────────────────────────────────────────────────

const SAFE_PATH = /^[A-Za-z0-9._\-/]+$/;
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/** Returns null when the path may be changed by an agent, else the first violation code. */
export function checkPath(raw: unknown): AllowlistViolationCode | null {
  if (typeof raw !== "string" || raw.length === 0) return "path_empty";
  if (raw.length > LIMITS.maxPath) return "path_too_long";
  if (/[\u0000-\u001f\u007f]/.test(raw)) return "path_control_char";
  if (raw.includes("\\")) return "path_backslash";
  if (raw.includes("%")) return "path_encoded";
  if (raw.startsWith("/")) return "path_absolute";
  if (/^[A-Za-z]:/.test(raw)) return "path_drive_letter";
  if (!SAFE_PATH.test(raw)) return "path_bad_chars";
  const segments = raw.split("/");
  if (segments.some(s => s === "." || s === "..")) return "path_dot_segment";
  if (segments.some(s => s === "")) return "path_not_normalised";          // "a//b", "a/", leading "/" handled above
  if (segments.some(s => s.endsWith(".") || WINDOWS_DEVICE.test(s))) return "path_reserved_name";
  if (isDenied(raw)) return "path_denied";                                   // deny wins over allow, also for folders
  if (!ALLOW_RE.some(re => re.test(raw))) return "path_not_allowed";
  return null;
}

/** For reports and logs: never echo control characters or unbounded input. */
function reportPath(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.slice(0, LIMITS.maxPath).replace(/[^\x20-\x7e]/g, "?");
}

// ─── Content ──────────────────────────────────────────────────────────────────────────────────────────────────────

const SECRET_PATTERNS: readonly (readonly [AllowlistViolationCode, RegExp])[] = [
  ["secret_anthropic_key", /sk-ant-[A-Za-z0-9_-]{10,}/],
  ["secret_github_token", /github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{30,}/],
  ["secret_private_key", /-----BEGIN [A-Z0-9 ]*PRIVATE KEY[A-Z ]*-----/],
  ["secret_supabase_secret_key", /sb_secret_[A-Za-z0-9_-]{10,}/],
];

const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000e-\u001f\u007f]/;
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
// Bidi embedding/override/isolate controls (Trojan Source) and invisible characters. ZWJ/ZWNJ stay allowed (emoji).
const HIDDEN_TEXT = /[‪-‮⁦-⁩​⁠᠎ᅟᅠㅤﾠ]|(?!^)﻿/;
const ENV_ACCESS = /\bprocess\s*(?:\.\s*env\b|\[\s*["'`]env["'`]\s*\])|\bNetlify\s*\.\s*env\b/;
// The session key everywhere; in code also any fragment of it, so it can't be assembled from pieces.
const SESSION_KEY = /sb-[A-Za-z0-9]+-auth-token/;
const SESSION_KEY_FRAGMENT = /auth-token|code-verifier/i;

const isProse = (path: string): boolean => /\.(md|txt)$/i.test(path);
const isBrowserCode = (path: string): boolean => path.startsWith("src/") || path.startsWith("public/") || path === "index.html";

/**
 * True when `text` contains a JWT-shaped token whose payload mentions service_role (legacy Supabase key: bypasses RLS).
 * Linear: split into tokens first (a backtracking regex over 200 KB of base64 would be quadratic). The anon JWT passes.
 */
export function hasServiceRoleJwt(text: string): boolean {
  for (const token of text.split(/[^A-Za-z0-9_\-+/=.]+/)) {
    const parts = token.split(".");
    if (parts.length < 3) continue;
    for (let i = 1; i < parts.length - 1; i++) {
      const p = parts[i]!;
      if (p.length < 10) continue;
      if (Buffer.from(p, "base64").toString("utf8").includes("service_role")) return true;
    }
  }
  return false;
}

/** All content violations for one create/update file (path already checked). */
export function checkContent(path: string, content: string): AllowlistViolationCode[] {
  // String length ≤ UTF-8 byte length, so this rejects huge input before any O(n) work.
  if (content.length > LIMITS.maxBytes || Buffer.byteLength(content, "utf8") > LIMITS.maxBytes) return ["too_large"];
  const out: AllowlistViolationCode[] = [];
  if (CONTROL_CHARS.test(content)) out.push("binary_content");
  if (LONE_SURROGATE.test(content)) out.push("invalid_unicode");
  if (HIDDEN_TEXT.test(content)) out.push("hidden_text");
  for (const [code, re] of SECRET_PATTERNS) if (re.test(content)) out.push(code);
  if (hasServiceRoleJwt(content)) out.push("secret_service_role_jwt");
  if (isBrowserCode(path) && ENV_ACCESS.test(content)) out.push("env_in_browser_code");
  if (SESSION_KEY.test(content) || (!isProse(path) && SESSION_KEY_FRAGMENT.test(content))) out.push("session_storage_key");
  return out;
}

// ─── Red flags ────────────────────────────────────────────────────────────────────────────────────────────────────
// Shown, never blocking. Bounded quantifiers only ({0,300}), so no pattern backtracks across a whole file.

const RED_FLAG_RULES: readonly (readonly [RedFlagKind, RegExp])[] = [
  // Browser storage and cookies: the lead's tokens live in localStorage on this origin (console rules §10).
  ["storage", /\b(?:localStorage|sessionStorage|indexedDB|cookieStore)\b|\bdocument\s*\.\s*cookie\b|\bcaches\s*\.\s*(?:open|match|keys|delete|has)\b|\bnavigator\s*\.\s*storage\b/],
  // Anything near sign-in: the word "supabase", session or token fields, or an import from an auth module.
  ["supabase", /supabase|\bgetSession\s*\(|\b(?:access_token|refresh_token|provider_token)\b|\bfrom\s*["'`][^"'`\n]{0,300}\/auth\/|\bimport\s*\(\s*["'`][^"'`\n]{0,300}\/auth\//i],
  // Leaving the page or sending data elsewhere.
  ["navigation", /(?:^|[^.\w])location\s*=(?!=)|\b(?:window|document|self|top|parent|globalThis)\s*\.\s*location\s*=(?!=)|\blocation\s*\.\s*(?:href|host|hostname|protocol|pathname|search|hash|port)\s*=(?!=)|\blocation\s*\.\s*(?:assign|replace)\s*\(|\b(?:window|self|globalThis|top|parent)\s*\.\s*open\s*\(|\bsendBeacon\s*\(|\bpostMessage\s*\(|<meta\b[^>]{0,300}http-equiv\s*=\s*["']?refresh|<form\b|\.\s*requestSubmit\s*\(/i],
  // Code or HTML built at run time, and the usual obfuscation helpers.
  ["dynamic_code", /\beval\s*\(|\bnew\s+Function\s*\(|\bFunction\s*\(\s*["'`]|\bset(?:Timeout|Interval)\s*\(\s*["'`]|\bimport\s*\(\s*(?!["'`]\.{0,2}\/)|javascript:|\b(?:innerHTML|outerHTML)\s*\+?=|\binsertAdjacentHTML\s*\(|\bdocument\s*\.\s*write(?:ln)?\s*\(|\bcreateContextualFragment\s*\(|\bsetHTMLUnsafe\s*\(|\batob\s*\(|\bString\s*\.\s*fromCharCode\b|\bunescape\s*\(|\bURL\s*\.\s*createObjectURL\s*\(|\b(?:window|globalThis|self|document)\s*\[/],
  // New scripts, frames or workers (diffed against oldContent when given).
  ["new_script", /<script\b[^>]{0,300}>?|<(?:iframe|frame|object|embed|portal|base)\b[^>]{0,300}>?|\bimportScripts\s*\([^)]{0,300}\)?|\bnew\s+(?:Shared)?Worker\s*\([^)]{0,300}\)?|\bserviceWorker\s*\.\s*register\s*\([^)]{0,300}\)?|\bcreateElement\s*\(\s*["'`](?:script|iframe|frame|object|embed)["'`]|<link\b[^>]{0,300}\brel\s*=\s*["']?(?:modulepreload|preload|prefetch|manifest|import)[^>]{0,300}>?|\baddModule\s*\(/gi],
];

// D-002 safety wording and the things it links to. A change to any line that names one of these is a red flag.
const SAFETY_TERMS = /safe to swim|safe for swimming|rip current|lifeguard|beach flag|double red|purple flag|red flag|weather\.gov|National Weather Service|\bNWS\b|nwsSurfZoneUrl|lightning|thunder|high surf|heat advisory|dangerous swimming|UV index/i;

/** Trimmed lines that name a safety term. */
function safetyLines(text: string): Set<string> {
  const out = new Set<string>();
  for (const line of text.split(/\r?\n/)) if (line.length <= 2000 && SAFETY_TERMS.test(line)) out.add(line.trim());
  return out;
}

/** True when the safety lines differ (added, removed or changed). Without old content, any safety line counts. */
function touchesSafetyCopy(content: string | null, oldContent: string | undefined): boolean {
  const now = content === null ? new Set<string>() : safetyLines(content);
  if (oldContent === undefined) return now.size > 0;
  const before = safetyLines(oldContent);
  return now.size !== before.size || [...now].some(l => !before.has(l));
}

// Code that runs outside a page view: everything under tests/** (run on developer machines and in CI, where real
// credentials sit in the environment), and Node or runtime APIs, persistent registrations or background work anywhere.
const RUNS_LOCALLY = /\bfrom\s*["'`]node:|\bimport\s*\(\s*["'`]node:|\bchild_process\b|\brequire\s*\(|\bprocess\s*\.\s*(?:env|exit|argv|cwd|kill|binding)\b|\b(?:Deno|Bun)\s*\.|\bregisterProtocolHandler\s*\(|\bperiodicSync\b|\bbackgroundFetch\b|\bpushManager\b|\bsetAppBadge\s*\(/;

// Absolute URLs (any number of slashes or backslashes after the scheme: browsers accept "https:\\x" and "https:x"),
// and protocol-relative URLs in strings or attributes. The host is what follows the last "@" (userinfo trick).
const ABSOLUTE_URL = /\b(?:https?|wss?|ftp):[\\/]{0,8}([^\s"'`<>()\\/?#]{1,300})/gi;
const RELATIVE_SCHEME_URL = /["'`(=]\s{0,8}[\\/]{2}([A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})+)/g;

function hostOf(authority: string): string {
  const afterAt = authority.slice(authority.lastIndexOf("@") + 1);
  return afterAt.replace(/:\d*$/, "").replace(/\.+$/, "").toLowerCase();
}

function isKnownHost(host: string): boolean {
  return KNOWN_HOSTS.includes(host) || KNOWN_HOST_SUFFIXES.some(s => host.endsWith(s));
}

function externalHosts(text: string): Set<string> {
  const hosts = new Set<string>();
  for (const re of [ABSOLUTE_URL, RELATIVE_SCHEME_URL]) {
    for (const m of text.matchAll(re)) {
      const host = hostOf(m[1] ?? "");
      if (host !== "" && !isKnownHost(host)) hosts.add(host);
    }
  }
  return hosts;
}

function matchesOf(text: string, re: RegExp): Set<string> {
  return new Set([...text.matchAll(re)].map(m => m[0].replace(/\s+/g, " ").toLowerCase()));
}

const hasNew = (now: Set<string>, before: Set<string> | null): boolean =>
  before === null ? now.size > 0 : [...now].some(x => !before.has(x));

/** Red-flag kinds for one file, in RED_FLAG_RULES order, then external_host. */
export function findRedFlags(path: string, content: string, oldContent?: string): RedFlagKind[] {
  if (isProse(path)) return [];
  const kinds: RedFlagKind[] = [];
  if (touchesSafetyCopy(content, oldContent)) kinds.push("safety_copy");
  if (path.startsWith("tests/") || RUNS_LOCALLY.test(content)) kinds.push("runs_locally");
  for (const [kind, re] of RED_FLAG_RULES) {
    if (kind === "new_script") {
      if (hasNew(matchesOf(content, re), oldContent === undefined ? null : matchesOf(oldContent, re))) kinds.push(kind);
    } else if (re.test(content)) {
      kinds.push(kind);
    }
  }
  if (hasNew(externalHosts(content), oldContent === undefined ? null : externalHosts(oldContent))) kinds.push("external_host");
  return kinds;
}

// ─── The entry point ──────────────────────────────────────────────────────────────────────────────────────────────

const FILE_KEYS = new Set(["path", "action", "content", "oldContent"]);
const ACTIONS = new Set(["create", "update", "delete"]);

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

export function validateProposalFiles(files: unknown): AllowlistResult {
  const violations: AllowlistViolation[] = [];
  const redFlags: RedFlag[] = [];
  const done = (): AllowlistResult => ({ ok: violations.length === 0, violations, redFlags });

  if (!Array.isArray(files)) { violations.push({ path: "", code: "not_a_list" }); return done(); }
  if (files.length < LIMITS.minFiles) { violations.push({ path: "", code: "too_few_files" }); return done(); }
  if (files.length > LIMITS.maxFiles) { violations.push({ path: "", code: "too_many_files" }); return done(); }

  const seen = new Set<string>();         // lower-cased paths: no duplicates, even differing only in case
  const valid: (readonly [string, string])[] = [];  // [lower-cased path, path as reported]
  for (const f of files as unknown[]) {
    if (!isPlainObject(f) || Object.keys(f).some(k => !FILE_KEYS.has(k))) {
      violations.push({ path: isPlainObject(f) ? reportPath(f["path"]) : "", code: "bad_file" });
      continue;
    }
    const { path, action, content, oldContent } = f;
    const shown = reportPath(path);
    if (typeof action !== "string" || !ACTIONS.has(action)) { violations.push({ path: shown, code: "bad_action" }); continue; }
    const pathCode = checkPath(path);
    if (pathCode !== null) { violations.push({ path: shown, code: pathCode }); continue; }
    const p = path as string;
    if (oldContent !== undefined && typeof oldContent !== "string") { violations.push({ path: shown, code: "bad_file" }); continue; }
    const key = p.toLowerCase();
    if (seen.has(key)) { violations.push({ path: shown, code: "path_duplicate" }); continue; }
    seen.add(key);
    valid.push([key, shown]);

    if (action === "delete") {
      if (content !== undefined) violations.push({ path: shown, code: "content_on_delete" });
      else if (!isProse(p) && typeof oldContent === "string" && touchesSafetyCopy(null, oldContent)) redFlags.push({ path: shown, kind: "safety_copy" });
      continue;
    }
    if (typeof content !== "string") { violations.push({ path: shown, code: "content_missing" }); continue; }
    for (const code of checkContent(p, content)) violations.push({ path: shown, code });
    for (const kind of findRedFlags(p, content, oldContent as string | undefined)) redFlags.push({ path: shown, kind });
  }

  // A file and a directory of the same name can't both exist in one git tree.
  for (const [a, shownA] of valid) {
    if (valid.some(([b]) => b.startsWith(a + "/"))) violations.push({ path: shownA, code: "path_conflict" });
  }
  return done();
}
