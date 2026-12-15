// Renders and lints the _headers file. Adapted from knowledge/netlify-engineer/examples/04-headers-and-csp/build-headers.mjs
// (tested in Chromium there). Docs: https://docs.netlify.com/manage/routing/headers/
//
// Why every block repeats the full security set: Netlify's docs don't say how overlapping blocks (/* and /auth/*) combine.
// Whatever it does (first match, last match, override, collapse) the CSP, nosniff and Permissions-Policy still arrive.
import { supabaseOrigin } from "./env-rules.mjs";

export const PLACEHOLDER = "__SUPABASE_ORIGIN__";
const OPEN_METEO = ["https://api.open-meteo.com", "https://marine-api.open-meteo.com", "https://geocoding-api.open-meteo.com"];
const BASE_HEADERS = ["content-security-policy", "x-content-type-options", "referrer-policy", "permissions-policy", "strict-transport-security"];
const KNOWN_HEADERS = new Set([...BASE_HEADERS, "cache-control"]);

/** Parse a _headers file into [{ path, headers: [[name, value], ...] }] in file order. */
export function parseHeaders(text) {
  const blocks = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      blocks.push({ path: line.trim(), headers: [] });
      continue;
    }
    const i = line.indexOf(":");
    if (i < 0 || blocks.length === 0) throw new Error(`bad header line: ${line}`);
    blocks[blocks.length - 1].headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  }
  return blocks;
}

const get = (block, name) => block.headers.filter(([n]) => n.toLowerCase() === name).map(([, v]) => v);

/** Pure substitution, no validation. */
export function substitute(template, origin) {
  if (!template.includes(PLACEHOLDER)) throw new Error(`template has no ${PLACEHOLDER}: the CSP would not allow Supabase`);
  return template.replaceAll(PLACEHOLDER, origin);
}

/** Checks the rendered file. Returns a list of problems (empty = good). */
export function lintHeaders(text, { supabase }) {
  const problems = [];
  if (/__[A-Z_]+__/.test(text)) problems.push("an unreplaced __PLACEHOLDER__ is still present");
  let blocks;
  try {
    blocks = parseHeaders(text);
  } catch (e) {
    return [String(e.message)];
  }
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
    if (get(b, "strict-transport-security")[0] !== "max-age=31536000") problems.push(`${b.path}: Strict-Transport-Security must be "max-age=31536000"`);
  }

  const directives = Object.fromEntries(
    baseCsp
      .split(";")
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => {
        const [name, ...vals] = d.split(/\s+/);
        return [name, vals];
      }),
  );
  if (JSON.stringify(directives["default-src"]) !== '["\'self\'"]') problems.push("CSP default-src must be 'self'");
  if (JSON.stringify(directives["script-src"]) !== '["\'self\'"]') problems.push("CSP script-src must be 'self' only");
  if (JSON.stringify(directives["style-src"]) !== '["\'self\'"]') problems.push("CSP style-src must be 'self' only");
  if (JSON.stringify(directives["frame-ancestors"]) !== '["\'none\'"]') problems.push("CSP frame-ancestors must be 'none'");
  if (JSON.stringify(directives["base-uri"]) !== '["\'none\'"]') problems.push("CSP base-uri must be 'none'");
  if (JSON.stringify(directives["form-action"]) !== '["\'self\'"]') problems.push("CSP form-action must be 'self'");
  if (/'unsafe-(inline|eval)'/.test(baseCsp)) problems.push("CSP has unsafe-inline or unsafe-eval");
  const wanted = new Set(["'self'", ...OPEN_METEO, supabase]);
  const connect = directives["connect-src"] ?? [];
  for (const src of connect) if (!wanted.has(src)) problems.push(`CSP connect-src has an unexpected source: ${src}`);
  if (!connect.includes(supabase)) problems.push("CSP connect-src does not include the Supabase origin");
  if (/\*/.test(baseCsp)) problems.push("CSP contains a wildcard");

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
  need("/console/*", "cache-control", "no-store");
  need("/auth/*", "referrer-policy", "no-referrer");
  need("/*", "referrer-policy", "strict-origin-when-cross-origin");
  const order = blocks.map((b) => b.path);
  if (order.indexOf("/auth/*") < order.indexOf("/*")) problems.push("/auth/* must come after /*");
  return problems;
}

/** Substitute the origin into the template and lint. Throws with every problem listed. */
export function renderHeaders(template, origin) {
  if (supabaseOrigin(origin) !== origin) throw new Error("the Supabase origin must be exactly https://<project-ref>.supabase.co");
  const out = substitute(template, origin);
  const problems = lintHeaders(out, { supabase: origin });
  if (problems.length) throw new Error(`headers lint failed:\n- ${problems.join("\n- ")}`);
  return out;
}
