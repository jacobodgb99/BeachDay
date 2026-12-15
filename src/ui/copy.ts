// Copy deck access. Every visible string comes from Wren's decks in src/copy/*.json (never hard-coded in a screen).
// `t(deck, key, vars)` fills {placeholders}; `literal(deck, key)` does NOT (code blocks and env notes keep {{ .Token }} as is).
// A missing key logs an error and renders nothing, so a key name is never shown to a person (tests/unit/ui/copy-keys.test.ts
// fails the build's test run first).
import auth from "../copy/auth.en.json";
import en from "../copy/en.json";
import { PENDING } from "./copy-pending.ts";

export interface Deck {
  readonly [key: string]: unknown;
}
export type Vars = Readonly<Record<string, string | number>>;

export const decks = { en: en as Deck, auth: auth as Deck, pending: PENDING as Deck };

function raw(deck: Deck, key: string): string | null {
  const entry = deck[key];
  if (typeof entry === "object" && entry !== null && "text" in entry && typeof entry.text === "string") return entry.text;
  return null;
}

export function literal(deck: Deck, key: string): string {
  const text = raw(deck, key);
  if (text === null) {
    console.error(`copy: missing key ${key}`);
    return "";
  }
  return text;
}

export function fill(text: string, vars: Vars | undefined): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

export function tIn(deck: Deck, key: string, vars?: Vars): string {
  return fill(literal(deck, key), vars);
}

/** Forecast, shell, install and update copy (src/copy/en.json), then the pending keys (see copy-pending.ts). */
export function t(key: string, vars?: Vars): string {
  const deck = raw(en as Deck, key) !== null ? (en as Deck) : (PENDING as Deck);
  return tIn(deck, key, vars);
}

/** Sign-in copy (src/copy/auth.en.json). */
export function ta(key: string, vars?: Vars): string {
  return tIn(auth as Deck, key, vars);
}
