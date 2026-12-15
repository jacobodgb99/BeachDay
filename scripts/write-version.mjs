#!/usr/bin/env node
// Writes dist/version.json (which commit is live: smoke test and the console read it) and stamps the build id into
// dist/sw.js (placeholder __BUILD_ID__, so the service worker's cache name changes with every commit).
//   node scripts/write-version.mjs [dist=dist]
// Reads only COMMIT_REF, BRANCH, CONTEXT, DEPLOY_ID (Netlify build variables, not secret). Never reads secrets.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const BUILD_ID_PLACEHOLDER = "__BUILD_ID__";
const clean = (v, re, max) => (typeof v === "string" && re.test(v) ? v.slice(0, max) : undefined);

export function run(argv = process.argv.slice(2), env = process.env, log = console, now = new Date()) {
  const dist = argv[0] ?? "dist";
  if (!existsSync(dist)) {
    log.error(`write-version: FAILED: ${dist}/ does not exist (run vite build first)`);
    return 1;
  }
  const commit = clean(env.COMMIT_REF, /^[0-9a-f]{7,64}$/i, 64);
  const local = commit === undefined;
  const version = {
    commit: commit ?? "local",
    shortCommit: commit ? commit.slice(0, 7) : "local",
    branch: clean(env.BRANCH, /^[\w./-]{1,100}$/, 100) ?? null,
    context: clean(env.CONTEXT, /^[\w-]{1,40}$/, 40) ?? (local ? "local" : null),
    deployId: clean(env.DEPLOY_ID, /^[\w-]{1,40}$/, 40) ?? null,
    builtAt: now.toISOString(),
  };
  writeFileSync(join(dist, "version.json"), JSON.stringify(version, null, 2) + "\n");

  const sw = join(dist, "sw.js");
  let stamped = false;
  if (existsSync(sw)) {
    const text = readFileSync(sw, "utf8");
    if (text.includes(BUILD_ID_PLACEHOLDER)) {
      const id = commit ? commit.slice(0, 12) : `local-${now.getTime().toString(36)}`;
      writeFileSync(sw, text.replaceAll(BUILD_ID_PLACEHOLDER, id));
      stamped = true;
    }
  }
  log.log(`write-version: wrote ${join(dist, "version.json")} (commit ${version.shortCommit}, context ${version.context ?? "unknown"})${stamped ? ", stamped dist/sw.js" : ""}`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(run());
