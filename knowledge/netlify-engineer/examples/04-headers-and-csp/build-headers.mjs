#!/usr/bin/env node
// Renders public/_headers (template) into dist/_headers for a Netlify build, and lints it.
//   node build-headers.mjs <template> <out>      reads VITE_SUPABASE_URL from the environment
// Exit 0 = written. Exit 1 = nothing written (bad URL, missing placeholder, lint failure).
// Sources: Netlify headers https://docs.netlify.com/manage/routing/headers/ ,
// Referrer Policy https://www.w3.org/TR/referrer-policy/ ,
// CSP https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const PLACEHOLDER = "__SUPABASE_ORIGIN__";
const OPEN_METEO = ["https://api.open-meteo.com", "https://marine-api.open-meteo.com", "https://geocoding-api.open-meteo.com"];
const BASE_HEADERS = ["content-security-policy", "x-content-type-options", "referrer-policy", "permissions-policy"];
const KNOWN_HEADERS = new Set([...BASE_HEADERS, "cache-control"]);

/** `https://<ref>.supabase.co` exactly (same rule as ../02-function-guards/guards.ts supabaseProjectOrigin). */
export function supabaseOrigin(raw) {
  if (!raw) return null;
  let u;
  try { u = new URL(raw); } catch { return null; }
  const ok = u.protocol === "https:" && /^[a-z0-9]+\.supabase\.co$/.test(u.hostname) && u.port === "" &&
    u.username === "" && u.password === "" && u.pathname === "/" && u.search === "" && u.hash === "";
  return ok ? u.origin : null;
}

/** Parse a _headers file into [{ path, headers: [[name, value], ...] }] in file order. */
export function parseHeaders(text) {
  const blocks = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) { blocks.push({ path: line.trim(), headers: [] }); continue; }
    const i = line.indexOf(":");
    if (i < 0 || blocks.length === 0) throw new Error(`bad header line: ${line}`);
    blocks[blocks.length - 1].headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  }
  return blocks;
}

const get = (block, name) => block.headers.filter(([n]) => n.toLowerCase() === name).map(([, v]) => v);

/** Pure substitution, no validation: used by the browser test with a local http origin. */
export function substitute(template, origin) {
  if (!template.includes(PLACEHOLDER)) throw new Error(`template has no ${PLACEHOLDER}: the CSP would not allow Supabase`);
  return template.replaceAll(PLACEHOLDER, origin);
}

/** Checks the rendered file. Returns a list of problems (empty = good). */
export function lintHeaders(text, { supabase }) {
  const problems = [];
  if (/__[A-Z_]+__/.test(text)) problems.push("an unreplaced __PLACEHOLDER__ is still present");
  let blocks;
  try { blocks = parseHeaders(text); } catch (e) { return [String(e.message)]; }
  const byPath = new Map(blocks.map((b) => [b.path, b]));
  const star = byPath.get("/*");
  if (!star) return [...problems, "no /* block"];
  const baseCsp = get(star, "content-security-policy")[0] ?? "";

  for (const b of blocks) {
    for (const [n] of b.headers) if (!KNOWN_HEADERS.has(n.toLowerCase())) problems.push(`${b.path}: unexpected header ${n}`);
    for (const h of BASE_HEADERS) if (get(b, h).length !== 1) problems.push(`${b.path}: needs exactly one ${h}`);
    if (get(b, "content-security-policy")[0] !== baseCsp) problems.push(`${b.path}: CSP differs from /*`);
    if (get(b, "x-content-type-options")[0] !== "nosniff") problems.push(`${b.path}: nosniff missing`);
    if (get(b, "permissions-policy")[0] !== get(star, "permissions-policy")[0]) problems.push(`${b.path}: Permissions-Policy differs from /*`);
  }

  // CSP content
  const directives = Object.fromEntries(baseCsp.split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
    const [name, ...vals] = d.split(/\s+/); return [name, vals];
  }));
  if (JSON.stringify(directives["default-src"]) !== '["\'self\'"]') problems.push("CSP default-src must be 'self'");
  if (JSON.stringify(directives["script-src"]) !== '["\'self\'"]') problems.push("CSP script-src must be 'self' only");
  if (JSON.stringify(directives["frame-ancestors"]) !== '["\'none\'"]') problems.push("CSP frame-ancestors must be 'none'");
  if (/'unsafe-(inline|eval)'/.test(baseCsp)) problems.push("CSP has unsafe-inline or unsafe-eval");
  const wanted = new Set(["'self'", ...OPEN_METEO, supabase]);
  const connect = directives["connect-src"] ?? [];
  for (const src of connect) if (!wanted.has(src)) problems.push(`CSP connect-src has an unexpected source: ${src}`);
  if (!connect.includes(supabase)) problems.push("CSP connect-src does not include the Supabase origin");
  if (/\*/.test(baseCsp)) problems.push("CSP contains a wildcard");

  // Cache rules and ordering
  if (get(star, "cache-control").length) problems.push("/* must not set Cache-Control (it would combine with the per-path rules)");
  const need = (path, header, value) => {
    const b = byPath.get(path);
    if (!b) return problems.push(`no ${path} block`);
    if (get(b, header)[0] !== value) problems.push(`${path}: ${header} must be "${value}"`);
  };
  need("/sw.js", "cache-control", "no-cache");
  need("/manifest.webmanifest", "cache-control", "no-cache");
  need("/assets/*", "cache-control", "public, max-age=31536000, immutable");
  need("/auth/*", "cache-control", "no-store");
  need("/auth/*", "referrer-policy", "no-referrer");
  need("/*", "referrer-policy", "strict-origin-when-cross-origin");
  const order = blocks.map((b) => b.path);
  if (order.indexOf("/auth/*") < order.indexOf("/*")) problems.push("/auth/* must come after /*");
  return problems;
}

/** Validate the environment, substitute, lint. Throws with every problem listed. */
export function renderHeaders(template, env) {
  const origin = supabaseOrigin(env.VITE_SUPABASE_URL);
  if (!origin) throw new Error("VITE_SUPABASE_URL must be exactly https://<project-ref>.supabase.co (no path, port, wildcard or custom domain)");
  const out = substitute(template, origin);
  const problems = lintHeaders(out, { supabase: origin });
  if (problems.length) throw new Error(`headers lint failed:\n- ${problems.join("\n- ")}`);
  return out;
}

// ---- How Netlify might combine overlapping blocks (undocumented), so the design is safe under each ----

const toRegex = (pattern) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*")}$`);

/** mode: "merge" (later block overrides), "collapse" (same name joined with ", "), "first" (first matching block only), "last". */
export function resolveHeaders(blocks, pathname, mode) {
  const hit = blocks.filter((b) => toRegex(b.path).test(pathname));
  const used = mode === "first" ? hit.slice(0, 1) : mode === "last" ? hit.slice(-1) : hit;
  const out = {};
  for (const b of used) {
    for (const [name, value] of b.headers) {
      const k = name.toLowerCase();
      out[k] = mode === "collapse" && k in out ? `${out[k]}, ${value}` : value;
    }
  }
  return out;
}

/** Referrer Policy spec: the LAST recognised token in the header wins (https://www.w3.org/TR/referrer-policy/#parse-referrer-policy-from-header). */
const POLICIES = new Set(["no-referrer", "no-referrer-when-downgrade", "same-origin", "origin", "strict-origin",
  "origin-when-cross-origin", "strict-origin-when-cross-origin", "unsafe-url"]);
export function effectiveReferrerPolicy(headerValue) {
  let policy = "";
  for (const t of (headerValue ?? "").split(",").map((s) => s.trim().toLowerCase())) if (POLICIES.has(t)) policy = t;
  return policy;
}

// ---- CLI ----
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [template, out] = process.argv.slice(2);
  if (!template || !out) { console.error("usage: build-headers.mjs <template> <out>"); process.exit(2); }
  try {
    writeFileSync(out, renderHeaders(readFileSync(template, "utf8"), process.env));
    console.log(`build-headers: wrote ${out}`);
  } catch (e) {
    console.error(`build-headers: ${e.message}`); // the message never contains env values other than the rule text
    process.exit(1);
  }
}
