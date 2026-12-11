// Bundles the real @supabase/supabase-js for the browser into node_modules/.vendor/supabase.js
// (node_modules is git-ignored, so the ~200 KB bundle is never committed). Run by the webServer command.
import { rolldown } from "rolldown";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const here = import.meta.dirname;
const out = join(here, "node_modules", ".vendor");
mkdirSync(out, { recursive: true });
const entry = join(out, "entry.mjs");
writeFileSync(entry, `export { createClient } from "@supabase/supabase-js";\n`);
const bundle = await rolldown({ input: entry, platform: "browser", cwd: here });
await bundle.write({ file: join(out, "supabase.js"), format: "iife", name: "SB", minify: true });
console.log("bundled supabase-js ->", join(out, "supabase.js"));
