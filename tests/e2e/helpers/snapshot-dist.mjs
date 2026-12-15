// Run by the Playwright webServer right after `npm run build`: copies dist/ to a private directory that only this suite serves.
// Why: several people (and agents) build in the same checkout, and every build rewrites dist/ (a local build with NO Supabase pair
// writes a different CSP origin than the e2e build's fake pair, which silently changed what the e2e run was testing). The copy is
// checked against the fake pair so a dist/ that was overwritten in between fails loudly instead of testing the wrong build.
//   node tests/e2e/helpers/snapshot-dist.mjs        (env: VITE_SUPABASE_URL, the fake pair from tests/e2e/helpers/env.ts)
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..", "..", "..");
const from = join(root, "dist");
const to = join(root, "node_modules", ".cache", "beachday-e2e", "dist");
const url = process.env.VITE_SUPABASE_URL;

if (!url || !existsSync(join(from, "index.html"))) {
  console.error("snapshot-dist: dist/ or VITE_SUPABASE_URL is missing: run the build first, with the e2e environment");
  process.exit(1);
}
rmSync(to, { recursive: true, force: true });
mkdirSync(dirname(to), { recursive: true });
cpSync(from, to, { recursive: true });
const headers = existsSync(join(to, "_headers")) ? readFileSync(join(to, "_headers"), "utf8") : "";
if (!headers.includes(url)) {
  console.error("snapshot-dist: FAILED: dist/_headers does not allow the e2e Supabase origin, so another build overwrote dist/ while this one ran. Run the e2e suite again.");
  process.exit(1);
}
console.log(`snapshot-dist: ok (${to})`);
