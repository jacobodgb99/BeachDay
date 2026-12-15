// Environment rules shared by scripts/check-env.mjs (before the build) and scripts/scan-dist.mjs (after it).
// One source for the canonical forbidden-secret rule: docs/security/console-rules.md section 6.1 (review F-03),
// reference implementation knowledge/security-expert/examples/03-path-allowlist-and-secret-scan/scan-dist.ts,
// public-pair patterns knowledge/netlify-engineer/examples/02-function-guards/guards.ts.
// Every function here returns variable NAMES and reason codes only. Nothing in this file prints or returns a value.

/** The only VITE_ variables that may exist. Vite embeds every VITE_* value in the bundle (public by design, D-007). */
export const PUBLIC_VITE = ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"];

/** Canonical rule: a NAME matching this is forbidden even when its value is empty (being set is the misconfiguration). */
export const FORBIDDEN_NAME = /(^|_)SERVICE_(ROLE|KEY)|^(VITE_|NEXT_PUBLIC_)?SUPABASE_.*(SECRET|JWT|SERVICE)/i;

/** Secrets by name (console rules section 6). CONSOLE_PASSWORD_HASH and SESSION_SECRET are retired with D-007. */
export const SECRET_ENV = ["ANTHROPIC_API_KEY", "GITHUB_TOKEN", "GITHUB_READ_TOKEN", "JOB_HMAC_KEY"];
/** Any other non-VITE_ variable whose name looks secret is searched for in dist/ too (a new secret nobody listed yet). */
const SECRET_NAME = /SECRET|TOKEN|PASSWORD|PRIVATE|HMAC|SERVICE_ROLE|API_KEY/i;
/** Names that match SECRET_NAME but are plain configuration (a number of tokens, not a token). */
const NOT_SECRET = new Set(["AGENT_DAILY_TOKEN_BUDGET"]);

export const PREFIXES = [
  ["Anthropic key", /sk-ant-[A-Za-z0-9_-]{10,}/],
  ["GitHub fine-grained token", /github_pat_[A-Za-z0-9_]{20,}/],
  ["GitHub classic token", /gh[pousr]_[A-Za-z0-9]{30,}/],
  ["private key", /-----BEGIN [A-Z0-9 ]*PRIVATE KEY[A-Z ]*-----/],
  ["Supabase secret key", /sb_secret_[A-Za-z0-9_-]{10,}/],
];

export const PUBLISHABLE_KEY = /^sb_publishable_[A-Za-z0-9_-]{10,}$/;

/**
 * True if the text holds a dotted token (3 or more parts) in which any MIDDLE part decodes (base64 or base64url) to text
 * containing service_role: a legacy Supabase key that bypasses RLS. Deliberately loose (Ward F-05, same idea as
 * allowlist.ts hasServiceRoleJwt): it needs no `eyJ` prefix and no valid JSON, so a re-encoded or truncated payload still fails.
 */
export function hasServiceRoleJwt(text) {
  for (const token of text.split(/[^A-Za-z0-9_\-+/=.]+/)) {
    const parts = token.split(".");
    if (parts.length < 3) continue;
    for (let i = 1; i < parts.length - 1; i++) {
      const p = parts[i];
      if (p.length < 10) continue;
      if (Buffer.from(p, "base64").toString("utf8").includes("service_role")) return true;
    }
  }
  return false;
}

/** `https://<project-ref>.supabase.co` exactly (same rule as guards.ts supabaseProjectOrigin). Returns the origin or null. */
export function supabaseOrigin(raw) {
  if (!raw) return null;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const ok =
    u.protocol === "https:" && /^[a-z0-9]+\.supabase\.co$/.test(u.hostname) && u.port === "" && u.username === "" &&
    u.password === "" && u.pathname === "/" && u.search === "" && u.hash === "";
  // The raw string must be the bare origin: a trailing slash is rejected because the Functions' guard rejects it too.
  return ok && raw === u.origin ? u.origin : null;
}

/** Names of variables caught by the canonical forbidden rule (by name, or by value: sb_secret_ or a service_role JWT). */
export function forbiddenEnv(env) {
  return Object.entries(env)
    .filter(([k, v]) => FORBIDDEN_NAME.test(k) || (typeof v === "string" && (v.includes("sb_secret_") || hasServiceRoleJwt(v))))
    .map(([k]) => k)
    .sort();
}

/** Names of VITE_ variables other than the public pair (set to anything, even empty). */
export function unexpectedViteEnv(env) {
  return Object.keys(env)
    .filter((k) => k.startsWith("VITE_") && !PUBLIC_VITE.includes(k))
    .sort();
}

/** [name, value] of secrets whose VALUE must never appear in dist/. Values are used for matching only. */
export function secretValues(env) {
  return Object.entries(env)
    .filter(([k, v]) => {
      if (typeof v !== "string" || k.startsWith("VITE_")) return false;
      if (SECRET_ENV.includes(k)) return v.length >= 8;
      return SECRET_NAME.test(k) && !NOT_SECRET.has(k) && v.length >= 12;
    })
    .map(([k, v]) => [k, v]);
}

const present = (v) => typeof v === "string" && v !== "";

/**
 * Checks the build environment. Returns { errors, warnings, local, supabaseOrigin }.
 * - A local build (BEACHDAY_LOCAL_BUILD=1) may omit the public pair and may have ANTHROPIC_BASE_URL set (a developer
 *   machine, never deployed). It is refused on Netlify (NETLIFY=true): a deploy must always have the real pair.
 * - Messages name variables, never values.
 */
export function checkEnv(env) {
  const errors = [];
  const warnings = [];
  const local = env.BEACHDAY_LOCAL_BUILD === "1";
  const onNetlify = env.NETLIFY === "true";
  if (local && onNetlify) errors.push("BEACHDAY_LOCAL_BUILD=1 is set on Netlify: a deploy must use the real Supabase public pair (remove the variable)");

  for (const name of forbiddenEnv(env)) {
    errors.push(`forbidden variable ${name}: a Supabase secret or service_role key must never be set (console rules section 6.1)`);
  }
  for (const name of unexpectedViteEnv(env)) {
    errors.push(`unexpected variable ${name}: Vite publishes every VITE_ value; only ${PUBLIC_VITE.join(" and ")} may exist`);
  }
  if ("ANTHROPIC_BASE_URL" in env) {
    if (local && !onNetlify) {
      warnings.push("ANTHROPIC_BASE_URL is set in this shell: ignored for a local build. On Netlify it must never be set (D-006)");
    } else {
      errors.push("ANTHROPIC_BASE_URL is set: Claude usage would be billed in Netlify credits through AI Gateway (D-006). Delete the variable");
    }
  }

  const rawUrl = env.VITE_SUPABASE_URL;
  const rawKey = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const noUrl = !present(rawUrl);
  const noKey = !present(rawKey);
  let origin = null;
  if (noUrl && noKey) {
    if (local && !onNetlify) {
      warnings.push(
        "LOCAL BUILD: VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are not set. Sign-in will not work in this build, " +
          "and its dist/ must never be deployed.",
      );
    } else {
      errors.push("VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are not set (Netlify UI, Site configuration, Environment variables)");
    }
  } else {
    if (noUrl) errors.push("VITE_SUPABASE_URL is not set");
    else if ((origin = supabaseOrigin(rawUrl)) === null) errors.push("VITE_SUPABASE_URL must be exactly https://<project-ref>.supabase.co (no path, port or custom domain)");
    if (noKey) errors.push("VITE_SUPABASE_PUBLISHABLE_KEY is not set");
    else if (!PUBLISHABLE_KEY.test(rawKey)) errors.push("VITE_SUPABASE_PUBLISHABLE_KEY must start with sb_publishable_ (the publishable key, never a secret or legacy key)");
  }
  return { errors, warnings, local: local && !onNetlify, supabaseOrigin: origin };
}
