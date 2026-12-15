// Post-build secret scan (D-004: Netlify secret scanning isn't on the Free plan). Run as the last build step:
//   node scan-dist.ts dist
// Fails if any secret env VALUE, a known key prefix, a Supabase secret key (sb_secret_) or a legacy service_role JWT
// appears in any built file. The public pair (VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY = sb_publishable_…) is
// meant to be in the bundle and passes.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { hasServiceRoleJwt } from "./allowlist.ts";

/** Secrets by name (docs/security/console-rules.md §6). CONSOLE_PASSWORD_HASH and SESSION_SECRET are gone with D-007. */
export const SECRET_ENV = ["ANTHROPIC_API_KEY", "GITHUB_TOKEN", "GITHUB_READ_TOKEN", "JOB_HMAC_KEY"];
/** Any other non-VITE_ variable whose name looks secret is checked too (a new secret nobody added to the list). */
const SECRET_NAME = /SECRET|TOKEN|PASSWORD|PRIVATE|HMAC|SERVICE_ROLE|API_KEY/i;
export const PREFIXES = [/sk-ant-[A-Za-z0-9_-]{10,}/, /github_pat_[A-Za-z0-9_]{20,}/, /gh[pousr]_[A-Za-z0-9]{30,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /sb_secret_[A-Za-z0-9_-]{10,}/];

export function secretValues(env: Record<string, string | undefined>): [string, string][] {
  return Object.entries(env)
    .filter(([k, v]) => v && v.length >= 8 && !k.startsWith("VITE_") && (SECRET_ENV.includes(k) || SECRET_NAME.test(k)))
    .map(([k, v]) => [k, v!]);
}

/** The only VITE_* variables allowed (public by design). Vite embeds every VITE_* value in the bundle, so any other one fails. */
export const PUBLIC_VITE = ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"];

/**
 * The canonical forbidden-secret rule (docs/security/console-rules.md §6.1, review F-03). One rule for the Function env
 * guard (_lib/supabase-auth.ts), Penny's and Juno's examples, doc 05 AUTH-ENV-01/02 and this build-time scan.
 * - A NAME matching FORBIDDEN_NAME fails even when its value is empty: being set is the misconfiguration.
 * - A VALUE that contains sb_secret_ or a service_role JWT fails, whatever the name (substring, not startsWith).
 * Returns variable names only, never values.
 */
export const FORBIDDEN_NAME = /(^|_)SERVICE_(ROLE|KEY)|^(VITE_|NEXT_PUBLIC_)?SUPABASE_.*(SECRET|JWT|SERVICE)/i;
export function forbiddenEnv(env: Record<string, string | undefined>): string[] {
  return Object.entries(env)
    .filter(([k, v]) => FORBIDDEN_NAME.test(k) || (typeof v === "string" && (v.includes("sb_secret_") || hasServiceRoleJwt(v))))
    .map(([k]) => k);
}

export function scan(dir: string, env: Record<string, string | undefined> = process.env): string[] {
  const values = secretValues(env);
  const hits: string[] = forbiddenEnv(env).map(k => `env: forbidden variable ${k} (console rules §6.1)`);
  hits.push(...Object.keys(env)
    .filter(k => k.startsWith("VITE_") && !PUBLIC_VITE.includes(k) && env[k])
    .map(k => `env: unexpected VITE_ variable ${k} (only ${PUBLIC_VITE.join(", ")} may be public)`));
  const pk = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (pk && !pk.startsWith("sb_publishable_")) hits.push("env: VITE_SUPABASE_PUBLISHABLE_KEY does not start with sb_publishable_");
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      const text = readFileSync(p, "latin1");                                // byte-safe for binaries too
      for (const [k, v] of values) if (text.includes(v)) hits.push(`${p}: value of ${k}`);
      for (const re of PREFIXES) if (re.test(text)) hits.push(`${p}: matches ${re.source.slice(0, 12)}…`);
      if (hasServiceRoleJwt(text)) hits.push(`${p}: JWT with role service_role`);
    }
  };
  walk(dir);
  return hits;                                                                  // never print the secret itself
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const hits = scan(process.argv[2] ?? "dist");
  if (hits.length) { console.error("Secret scan FAILED:\n" + hits.join("\n")); process.exit(1); }
  console.log("Secret scan passed.");
}
