#!/usr/bin/env node
// First step of `npm run build`. Fails the build before any compile when the environment is unsafe:
//   - a Supabase secret / service_role key exists under any name or value (canonical rule, console rules 6.1)
//   - any VITE_ variable other than the public pair exists (Vite would publish it)
//   - ANTHROPIC_BASE_URL is set (D-006: Claude usage must not go through Netlify AI Gateway)
//   - the public pair is missing or malformed (VITE_SUPABASE_URL = https://<ref>.supabase.co, key = sb_publishable_...)
// BEACHDAY_LOCAL_BUILD=1 allows a clearly logged local build without the pair (never on Netlify).
// Output names variables only, never values.
import { pathToFileURL } from "node:url";
import { checkEnv } from "./lib/env-rules.mjs";

export function run(env = process.env, log = console) {
  const { errors, warnings, local } = checkEnv(env);
  for (const w of warnings) log.warn(`check-env: WARNING ${w}`);
  if (errors.length > 0) {
    for (const e of errors) log.error(`check-env: ERROR ${e}`);
    log.error(`check-env: FAILED (${errors.length} problem${errors.length === 1 ? "" : "s"})`);
    return 1;
  }
  log.log(local ? "check-env: ok (LOCAL BUILD, no Supabase pair)" : "check-env: ok");
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(run());
