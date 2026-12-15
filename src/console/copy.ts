// Console copy (Wren's src/copy/console.en.json) and sign-in copy (auth.en.json). Every visible console string comes from here.
import consoleDeck from "../copy/console.en.json";
import { ta, tIn, type Deck, type Vars } from "../ui/copy.ts";

const deck = consoleDeck as Deck;

export const tc = (key: string, vars?: Vars): string => tIn(deck, key, vars);
export const hasConsoleKey = (key: string): boolean => key in deck;
export { ta };

/** "1 agent" / "3 agents": keys ending .one and .other. */
export const plural = (base: string, count: number): string => tc(count === 1 ? `${base}.one` : `${base}.other`, { count });
