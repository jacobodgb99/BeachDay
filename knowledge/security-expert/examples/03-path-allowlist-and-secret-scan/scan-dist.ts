// Post-build secret scan (D-004: Netlify secret scanning isn't on the Free plan). Run as the last build step:
//   node scan-dist.ts dist
// Fails if any secret env VALUE, or a known key prefix, appears in any built file.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const SECRET_ENV = ["ANTHROPIC_API_KEY", "GITHUB_TOKEN", "SESSION_SECRET", "CONSOLE_PASSWORD_HASH"];
const PREFIXES = [/sk-ant-[A-Za-z0-9_-]{10,}/, /github_pat_[A-Za-z0-9_]{20,}/, /gh[pousr]_[A-Za-z0-9]{30,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/];

export function scan(dir: string, env: Record<string, string | undefined> = process.env): string[] {
  const values = SECRET_ENV.map(k => [k, env[k]] as const).filter(([, v]) => v && v.length >= 8);
  const hits: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      const text = readFileSync(p, "latin1");                                // byte-safe for binaries too
      for (const [k, v] of values) if (text.includes(v!)) hits.push(`${p}: value of ${k}`);
      for (const re of PREFIXES) if (re.test(text)) hits.push(`${p}: matches ${re.source.slice(0, 12)}…`);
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
