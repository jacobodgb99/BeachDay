// Info-page copy (src/copy/pages.en.json). `tp` fills {placeholders}; `lp` returns the text exactly as written (code blocks and
// environment notes keep {{ .Token }} and <project-ref> as literal text). `structure` is the deck's own order of sections.
import pagesDeck from "../../copy/pages.en.json";
import { fill, literal, type Deck, type Vars } from "../copy.ts";

const deck = pagesDeck as Deck;

export type Block = string | readonly string[];
export interface HowSection { readonly id: string; readonly blocks: readonly Block[] }
export interface ResourceGroup { readonly group: string; readonly items: readonly string[] }
export interface CodeBlock { readonly label: string; readonly lines: readonly string[] }
export interface GuideStep {
  readonly id: string;
  readonly intro: boolean;
  readonly steps: number;
  readonly check: boolean;
  readonly code?: readonly CodeBlock[];
  readonly env?: readonly string[];
}
export interface Structure {
  readonly how: readonly HowSection[];
  readonly resources: readonly ResourceGroup[];
  readonly guide: readonly GuideStep[];
}

export const structure = (pagesDeck as unknown as { _structure: Structure })._structure;

export const tp = (key: string, vars?: Vars): string => fill(literal(deck, key), vars);
export const lp = (key: string): string => literal(deck, key);
export const hasKey = (key: string): boolean => key in deck;
