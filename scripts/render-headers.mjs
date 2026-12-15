#!/usr/bin/env node
// Renders public/_headers (template with __SUPABASE_ORIGIN__) into dist/_headers and lints it.
//   node scripts/render-headers.mjs [template=public/_headers] [out=dist/_headers]
// Origin: VITE_SUPABASE_URL (validated by check-env). A local build without it (BEACHDAY_LOCAL_BUILD=1) uses a fake
// origin and says so loudly. Exit 1 = nothing written. Output never contains env values.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { checkEnv } from "./lib/env-rules.mjs";
import { renderHeaders } from "./lib/headers.mjs";

/** Local builds only. Valid pattern, but not a real project: the headers file of a local dist/ must never be deployed. */
export const LOCAL_ORIGIN = "https://localbuildnosupabase.supabase.co";

export function run(argv = process.argv.slice(2), env = process.env, log = console) {
  const [template = "public/_headers", out = "dist/_headers"] = argv;
  const { errors, local, supabaseOrigin } = checkEnv(env);
  const origin = supabaseOrigin ?? (local ? LOCAL_ORIGIN : null);
  if (!origin) {
    log.error(`render-headers: FAILED: ${errors[0] ?? "no Supabase origin"}`);
    return 1;
  }
  if (!existsSync(template)) {
    log.error(`render-headers: FAILED: ${template} not found`);
    return 1;
  }
  try {
    writeFileSync(out, renderHeaders(readFileSync(template, "utf8"), origin));
  } catch (e) {
    log.error(`render-headers: FAILED: ${e.message}`);
    return 1;
  }
  if (origin === LOCAL_ORIGIN) log.warn(`render-headers: WARNING LOCAL BUILD: ${out} uses a fake Supabase origin. Do not deploy this dist/.`);
  log.log(`render-headers: wrote ${out}`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(run());
