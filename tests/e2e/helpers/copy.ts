// Copy strings for assertions. Wren's decks are the source of truth, so a reworded or renamed string fails the test instead of drifting.
// Search order (later wins): Wren's example decks under knowledge/ux-designer-apple-hig, then any JSON deck in src/copy/ once the
// build bundles one (format: { "<key>": { "text": "...", "max": 40 } }). A missing key throws, so a rename is loud.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..", "..", "..");
const DECK_DIR = join(ROOT, "knowledge", "ux-designer-apple-hig", "examples", "02-copy-deck-lint");
const SRC_COPY = join(ROOT, "src", "copy");

type Deck = Record<string, { text: string }>;

function load(): Deck {
  const files = [join(DECK_DIR, "copy.en.json"), join(DECK_DIR, "copy.auth.en.json")];
  if (existsSync(SRC_COPY)) {
    for (const f of readdirSync(SRC_COPY).sort()) if (f.endsWith(".json") && !/\.es\./.test(f)) files.push(join(SRC_COPY, f));
  }
  const deck: Deck = {};
  for (const f of files) {
    if (!existsSync(f)) continue;
    const parsed = JSON.parse(readFileSync(f, "utf8")) as Record<string, unknown>;
    for (const [k, v] of Object.entries(parsed)) {
      if (k !== "_meta" && v && typeof v === "object" && typeof (v as { text?: unknown }).text === "string") deck[k] = v as { text: string };
    }
  }
  return deck;
}

const deck = load();

/** The English string for a copy key with {placeholders} filled in. */
export const c = (key: string, vars: Record<string, string> = {}): string => {
  const entry = deck[key];
  if (!entry) throw new Error(`copy key not found in the decks: ${key}`);
  return entry.text.replace(/\{(\w+)\}/g, (_, n: string) => vars[n] ?? `{${n}}`);
};

export const hasCopy = (key: string): boolean => key in deck;

/** Exact strings that D-002 and the attribution licence fix. Never reworded without a decision. */
export const NWS_LINK_TEXT = "Official rip current forecast (National Weather Service)";
// The skill says "Swim near a lifeguard and obey beach flags"; Wren's example deck says "Obey beach flags and lifeguards." Both name lifeguards and flags.
export const FLAGS_NOTICE = /lifeguard/i;
export const FLAGS_NOTICE_2 = /beach flags/i;
export const ATTRIBUTION = "Weather data by Open-Meteo.com";
