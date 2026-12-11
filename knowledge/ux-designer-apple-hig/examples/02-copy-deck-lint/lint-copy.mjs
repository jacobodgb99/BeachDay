// Lints Beach Day's copy deck. Exit 1 on any error.
// Rules come from D-002 (never imply swimming safety), HIG Writing ("If you can use fewer words, do so";
// one capitalization style per element type) and i18n readiness.
import { readFileSync } from "node:fs";

const [enPath = "copy.en.json", ...others] = process.argv.slice(2).length ? process.argv.slice(2) : ["copy.en.json", "copy.es.json"];
const load = (p) => JSON.parse(readFileSync(p, "utf8"));

const BANNED = [
  [/\bsafe\b/i, "never call the beach or water 'safe' (D-002)"],
  [/\bseguro|segura\b/i, "never call the beach or water 'seguro/segura' (D-002)"],
  [/\bno rip currents?\b/i, "never claim there are no rip currents (D-002)"],
  [/\bguarantee/i, "forecasts are not guarantees"],
  [/\b(lifeguard on duty|lifeguards are present)\b/i, "we don't know lifeguard staffing"],
  [/!/, "no exclamation marks (calm, factual tone)"],
  [/\b(please|oops|uh-oh)\b/i, "plain and direct; no filler"],
];
const SPANISH_GROWTH = 1.6; // Spanish runs ~30 % longer; allow up to 60 % before flagging layout risk
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

let errors = 0, warnings = 0;
const err = (f, k, m) => { errors++; console.log(`ERROR ${f} ${k}: ${m}`); };
const warn = (f, k, m) => { warnings++; console.log(`warn  ${f} ${k}: ${m}`); };

const en = load(enPath);
const keys = Object.keys(en).filter((k) => !k.startsWith("_"));
for (const k of keys) {
  const { text, max } = en[k];
  if (typeof text !== "string" || !text.trim()) { err(enPath, k, "empty text"); continue; }
  if (max && text.length > max) err(enPath, k, `${text.length} chars > budget ${max}`);
  for (const [re, why] of BANNED) if (re.test(text)) err(enPath, k, `"${text}": ${why}`);
  // sentence case: after the first word, no Capitalized words except proper nouns and units
  const proper = /^(Open-Meteo\.com|National|Weather|Service|UV|AM|PM|NWS|°F|Leave|Use|Drink|Showing|Connect|Obey)$/;
  const words = text.replace(/\{\w+\}/g, "").split(/\s+/).filter(Boolean).slice(1);
  for (const w of words) {
    const bare = w.replace(/[^\p{L}.\-°]/gu, "");
    if (/^\p{Lu}\p{Ll}/u.test(bare) && !proper.test(bare) && !/[.·(]\s*$/.test(text.slice(0, text.indexOf(w))))
      err(enPath, k, `"${w}" looks like Title Case (deck uses sentence case)`);
  }
  if (/^\s|\s$|\s{2}/.test(text)) err(enPath, k, "stray whitespace");
}
// required exact strings (D-002 and attribution)
const EXACT = { "link.rip": "Official rip current forecast (National Weather Service)", attribution: "Weather data by Open-Meteo.com" };
for (const [k, v] of Object.entries(EXACT)) if (en[k]?.text !== v) err(enPath, k, `must be exactly "${v}"`);

for (const p of others) {
  const tr = load(p);
  for (const k of keys) {
    if (!tr[k]) { err(p, k, "missing translation"); continue; }
    const t = tr[k].text;
    if (placeholders(t) !== placeholders(en[k].text)) err(p, k, `placeholders {${placeholders(t)}} ≠ English {${placeholders(en[k].text)}}`);
    for (const [re, why] of BANNED) if (re.test(t)) err(p, k, `"${t}": ${why}`);
    if (en[k].max && t.length > en[k].max * SPANISH_GROWTH) warn(p, k, `${t.length} chars: check layout (EN budget ${en[k].max})`);
  }
  for (const k of Object.keys(tr)) if (!k.startsWith("_") && !en[k]) err(p, k, "key not in English deck");
}
console.log(`${keys.length} keys, ${errors} errors, ${warnings} warnings`);
process.exit(errors ? 1 : 0);
