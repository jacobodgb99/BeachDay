#!/usr/bin/env node
// Last step of `npm run build`: our own secret scan (Netlify secret scanning is not on the Free plan, D-004).
//   node scripts/scan-dist.mjs [dir=dist]
// Fails (exit 1) if dist/ is missing or empty, if any file contains the VALUE of ANTHROPIC_API_KEY, GITHUB_TOKEN,
// GITHUB_READ_TOKEN or JOB_HMAC_KEY (or another non-VITE_ variable whose name looks secret), a key prefix (sk-ant-,
// github_pat_, gh?_, private key, sb_secret_) or a JWT whose payload says service_role; and if the build environment holds a
// forbidden Supabase variable or any VITE_ variable other than the public pair. `sb_publishable_...` and the project URL pass.
// The report names files, variables and rules. It never prints a secret.
// Patterns: docs/security/console-rules.md section 6; reference knowledge/security-expert/examples/03-path-allowlist-and-secret-scan.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { PREFIXES, PUBLISHABLE_KEY, forbiddenEnv, hasServiceRoleJwt, secretValues, unexpectedViteEnv } from "./lib/env-rules.mjs";

/** Returns a list of findings (empty = clean). */
export function scan(dir, env = process.env) {
  const hits = [];
  for (const k of forbiddenEnv(env)) hits.push(`env: forbidden variable ${k} (console rules 6.1)`);
  for (const k of unexpectedViteEnv(env)) hits.push(`env: unexpected VITE_ variable ${k} (only the Supabase public pair may exist)`);
  const pk = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (pk && !PUBLISHABLE_KEY.test(pk)) hits.push("env: VITE_SUPABASE_PUBLISHABLE_KEY does not look like sb_publishable_...");

  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [...hits, `${dir}: not a directory (nothing to scan)`];
  const values = secretValues(env);
  let files = 0;
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) {
        walk(p);
        continue;
      }
      files++;
      const text = readFileSync(p, "latin1"); // byte-safe for binary files too
      for (const [k, v] of values) if (text.includes(v)) hits.push(`${p}: contains the value of ${k}`);
      for (const [label, re] of PREFIXES) if (re.test(text)) hits.push(`${p}: matches ${label} pattern`);
      if (hasServiceRoleJwt(text)) hits.push(`${p}: JWT with role service_role`);
    }
  };
  walk(dir);
  if (files === 0) hits.push(`${dir}: contains no files (a scan of nothing proves nothing)`);
  return hits;
}

export function run(argv = process.argv.slice(2), env = process.env, log = console) {
  const dir = argv[0] ?? "dist";
  const hits = scan(dir, env);
  if (hits.length > 0) {
    log.error("scan-dist: FAILED");
    for (const h of hits) log.error(`  ${h}`);
    return 1;
  }
  log.log(`scan-dist: ${dir}/ is clean`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(run());
