// Lints Beach Day's copy decks. Exit 1 on any error.
// Rules come from D-002 (never imply swimming safety), HIG Writing ("If you can use fewer words, do so";
// one capitalization style per element type), i18n readiness, and the auth copy rules
// (never reveal whether an account exists; one vocabulary: "sign in", not "log in").
//
// No arguments: lints the forecast deck (copy.en.json + copy.es.json) and then the auth deck
//   (copy.auth.en.json + copy.auth.es.json).
// With arguments: node lint-copy.mjs <english-deck> [translation-deck ...]
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const jobs = args.length
  ? [{ en: args[0], others: args.slice(1) }]
  : [
      { en: "copy.en.json", others: ["copy.es.json"] },
      { en: "copy.auth.en.json", others: ["copy.auth.es.json"] },
    ];
const load = (p) => JSON.parse(readFileSync(p, "utf8"));

const BANNED = [
  [/\bsafe\b/i, "never call the beach or water 'safe' (D-002)"],
  [/\bseguro|segura\b/i, "never call the beach or water 'seguro/segura' (D-002)"],
  [/\bno rip currents?\b/i, "never claim there are no rip currents (D-002)"],
  [/\bguarantee/i, "forecasts are not guarantees"],
  [/\b(lifeguard on duty|lifeguards are present)\b/i, "we don't know lifeguard staffing"],
  [/!/, "no exclamation marks (calm, factual tone)"],
  [/\b(please|oops|uh-oh)\b/i, "plain and direct; no filler"],
  // Auth rules: sign-in, sign-up and reset messages must read the same whether or not an account exists.
  [/\bno\s+(account|user)\b/i, "never say that no account exists for an email (account enumeration)"],
  [/\balready\s+(registered|exists?|in use|taken|signed up)\b/i, "never say an email is already registered (account enumeration)"],
  [/\b(not found|not registered|isn't registered|doesn't exist|does not exist|no such)\b/i, "never say an account was not found (account enumeration)"],
  [/\b(wrong|incorrect|invalid)\s+(password|email|username)\b/i, "never say which of email or password was wrong (account enumeration)"],
  [/\bno existe\b|\bya existe\b|\bya est[aá] registrad[oa]\b|\bno est[aá] registrad[oa]\b/i, "never say whether an account exists (account enumeration, Spanish)"],
  [/\blog[\s-]?(in|out)\b/i, "use 'sign in' and 'sign out' (one vocabulary)"],
];
const SPANISH_GROWTH = 1.6; // Spanish runs ~30 % longer; allow up to 60 % before flagging layout risk
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

// Exact strings: the forecast deck must carry the NWS link and the attribution (D-002);
// the auth deck must carry Google's call to action as the branding guidelines allow it.
const EXACT_FORECAST = { "link.rip": "Official rip current forecast (National Weather Service)", attribution: "Weather data by Open-Meteo.com" };
const EXACT_AUTH = { "auth.google.button": "Continue with Google" };

let errors = 0, warnings = 0;
const err = (f, k, m) => { errors++; console.log(`ERROR ${f} ${k}: ${m}`); };
const warn = (f, k, m) => { warnings++; console.log(`warn  ${f} ${k}: ${m}`); };

function lintDeck(enPath, others) {
  const en = load(enPath);
  const keys = Object.keys(en).filter((k) => !k.startsWith("_"));
  const errorsBefore = errors, warningsBefore = warnings;
  for (const k of keys) {
    const { text, max } = en[k];
    if (typeof text !== "string" || !text.trim()) { err(enPath, k, "empty text"); continue; }
    if (max && text.length > max) err(enPath, k, `${text.length} chars > budget ${max}`);
    // A value that is only a URL is data, not wording: it skips the vocabulary and case rules (e.g. ".../social-login/..." is not "log in").
    const isUrl = /^https?:\/\/\S+$/.test(text.trim());
    if (!isUrl) for (const [re, why] of BANNED) if (re.test(text)) err(enPath, k, `"${text}": ${why}`);
    // sentence case: after the first word, no Capitalized words except proper nouns and units
    // proper nouns and names that keep their capital in mid-sentence (Beach Day, National Weather Service, Open-Meteo, Google, Supabase...)
    const proper = /^(Open-Meteo(\.com)?|National|Weather|Service|UV|AM|PM|NWS|°F|Leave|Use|Drink|Showing|Connect|Obey|Google|Beach|Day|Agents|Supabase)$/;
    // A deck may list its own proper nouns and product or button names in _meta.properNouns (new 2026-12-15, for the app, console and pages decks).
    const extraProper = new Set(en._meta?.properNouns ?? []);
    // _meta.caseExempt: regex sources of keys that quote third-party UI labels or document titles verbatim (e.g. "^guide\\.", "^res\\..*\\.title$").
    // Those keys skip only the Title Case check; every other rule still applies.
    const caseExempt = (en._meta?.caseExempt ?? []).some((src) => new RegExp(src).test(k));
    if (isUrl) continue;
    const clean = text.replace(/\{\w+\}/g, (m) => " ".repeat(m.length)); // keep positions
    const tokens = caseExempt ? [] : [...clean.matchAll(/\S+/g)].slice(1);
    for (const tok of tokens) {
      const w = tok[0];
      const bare = w.replace(/[^\p{L}.\-°]/gu, "");
      const core = bare.replace(/\.+$/, ""); // "Google." at the end of a sentence is still Google
      // a capital is fine at the start of a sentence: after . ! ? : · … or ( (checked at this token's own position, not the first match of the same word)
      if (/^\p{Lu}\p{Ll}/u.test(bare) && !proper.test(core) && !extraProper.has(core) && !/[.!?:·…(]\s*$/.test(clean.slice(0, tok.index)))
        err(enPath, k, `"${w}" looks like Title Case (deck uses sentence case)`);
    }
    if (/^\s|\s$|\s{2}/.test(text)) err(enPath, k, "stray whitespace");
  }
  // required exact strings (D-002, attribution, Google branding)
  // _meta.kind picks the exact-string rules: "forecast", "auth", or "console" / "pages" (none). Without it: auth if any key starts with "auth.", else forecast.
  const kind = en._meta?.kind ?? (keys.some((k) => k.startsWith("auth.")) ? "auth" : "forecast");
  const EXACT = { forecast: EXACT_FORECAST, auth: EXACT_AUTH }[kind] ?? {};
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
  console.log(`${enPath}: ${keys.length} keys, ${errors - errorsBefore} errors, ${warnings - warningsBefore} warnings`);
}

for (const j of jobs) lintDeck(j.en, j.others);
console.log(`total: ${errors} errors, ${warnings} warnings`);
process.exit(errors ? 1 : 0);
