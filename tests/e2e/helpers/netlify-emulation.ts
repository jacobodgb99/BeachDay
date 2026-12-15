// What `vite preview` does not do but Netlify does, emulated for the e2e run so the tests see production's behaviour:
//   1. Redirects: netlify.toml [[redirects]] with status 200 (/auth/* -> /auth/index.html, /console/* -> /console/index.html). A rule
//      applies only when no file exists at the path (Netlify's default, not "force"). Without this /auth/callback would get the wrong page.
//   2. Headers: _headers of the built snapshot (rendered by scripts/render-headers.mjs) is applied to document responses, so the Content-Security-Policy
//      is ENFORCED in the browser: an inline script, an inline style attribute or a request to a host outside connect-src fails the test
//      instead of passing in preview and breaking on Netlify.
// Both read the repo's own files, so the emulation cannot drift from them. A unit test (tests/unit/e2e-helpers) checks the parsers on the real files.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { BrowserContext } from "@playwright/test";
import { E2E_DIST } from "./env.ts";

const ROOT = resolve(import.meta.dirname, "..", "..", "..");
const DIST = E2E_DIST; // the suite's own snapshot of dist/, not dist/ (other builds rewrite that)

export interface RedirectRule { from: string; to: string; status: number }

export function parseRedirects(toml: string): RedirectRule[] {
  const rules: RedirectRule[] = [];
  for (const block of toml.split(/^\[\[redirects\]\]\s*$/m).slice(1)) {
    const body = block.split(/^\[/m)[0] ?? "";
    const get = (k: string) => new RegExp(`^\\s*${k}\\s*=\\s*"?([^"\\n#]+?)"?\\s*(?:#.*)?$`, "m").exec(body)?.[1];
    const from = get("from"), to = get("to"), status = Number(get("status") ?? 301);
    if (from && to) rules.push({ from, to, status });
  }
  return rules;
}

const fileExists = (urlPath: string): boolean => {
  const p = join(DIST, decodeURIComponent(urlPath));
  if (!p.startsWith(DIST) || !existsSync(p)) return false;
  return statSync(p).isDirectory() ? existsSync(join(p, "index.html")) : true;
};

/** The path a request is served from after Netlify's 200 rewrites (or the same path). */
export function rewrite(pathname: string, rules: readonly RedirectRule[], exists: (p: string) => boolean = fileExists): string {
  if (exists(pathname)) return pathname;
  for (const r of rules) {
    if (r.status !== 200) continue;
    const base = r.from.endsWith("/*") ? r.from.slice(0, -2) : null;
    const hit = base !== null ? pathname === base || pathname.startsWith(`${base}/`) : pathname === r.from;
    if (hit) return r.to;
  }
  return pathname;
}

export interface HeaderBlock { path: string; headers: Record<string, string> }

export function parseHeaders(text: string): HeaderBlock[] {
  const blocks: HeaderBlock[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) { blocks.push({ path: line.trim(), headers: {} }); continue; }
    const m = /^\s+([\w-]+):\s*(.*)$/.exec(line);
    if (m && blocks.length) blocks[blocks.length - 1]!.headers[m[1]!.toLowerCase()] = m[2]!.trim();
  }
  return blocks;
}

const patternToRegExp = (p: string) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);

/** Headers for a path: every matching block in file order, a later block overriding an earlier one. Cache-Control is dropped (not under test). */
export function headersFor(pathname: string, blocks: readonly HeaderBlock[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const b of blocks) if (patternToRegExp(b.path).test(pathname)) Object.assign(out, b.headers);
  delete out["cache-control"];
  return out;
}

export interface Emulation {
  /** Every Content-Security-Policy violation the browser reported (securitypolicyviolation events). Must stay empty. */
  readonly cspViolations: string[];
  /** False when dist/_headers does not exist (no build yet): the CSP is then not enforced and the harness spec says so. */
  readonly cspEnforced: boolean;
}

export async function installNetlifyEmulation(context: BrowserContext, origin: string): Promise<Emulation> {
  const toml = existsSync(join(ROOT, "netlify.toml")) ? readFileSync(join(ROOT, "netlify.toml"), "utf8") : "";
  const rules = parseRedirects(toml);
  const headerFile = join(DIST, "_headers");
  const blocks = existsSync(headerFile) ? parseHeaders(readFileSync(headerFile, "utf8")) : [];
  const state: Emulation = { cspViolations: [], cspEnforced: blocks.some((b) => "content-security-policy" in b.headers) };

  await context.exposeBinding("__bdCsp", (_src, v: string) => { state.cspViolations.push(v); });
  await context.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      const w = window as unknown as { __bdCsp?: (v: string) => void };
      w.__bdCsp?.(`${e.violatedDirective} blocked ${e.blockedURI || "inline"} (${e.sourceFile || "document"}:${e.lineNumber})`);
    });
  });

  await context.route(
    (u) => u.origin === origin,
    async (route) => {
      const req = route.request();
      if (req.resourceType() !== "document" || req.method() !== "GET") return route.fallback();
      const u = new URL(req.url());
      const target = rewrite(u.pathname, rules);
      const res = await route.fetch(target === u.pathname ? {} : { url: new URL(target + u.search, u).href });
      await route.fulfill({ response: res, headers: { ...res.headers(), ...headersFor(u.pathname, blocks) } });
    },
  );
  return state;
}
