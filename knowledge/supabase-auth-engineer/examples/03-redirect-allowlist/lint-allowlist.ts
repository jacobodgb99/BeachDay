// Run: node lint-allowlist.ts <file>   One URL per line; "#" starts a comment. Exit 1 when anything is flagged.
import { readFileSync } from 'node:fs';
import { lintAllowList } from './redirects.ts';

const PRODUCTION_ORIGIN = 'https://beach-day.example'; // placeholder: the real production origin goes here in the build phase
const file = process.argv[2];
if (!file) { console.error('usage: node lint-allowlist.ts <file>'); process.exit(2); }
const entries = readFileSync(file, 'utf8').split('\n').map((l) => l.replace(/#.*$/, '').trim()).filter(Boolean);
const findings = lintAllowList(entries, { productionOrigin: PRODUCTION_ORIGIN });
for (const f of findings) console.log(`FLAG  ${f.entry}  ->  ${f.problem}`);
console.log(`${entries.length} entries, ${findings.length} flagged`);
process.exit(findings.length === 0 ? 0 : 1);
