// Must NOT compile: forgets that an index can be undefined and that marine data can be null.
import type { Hour } from "../src/types/contracts.ts";
export function first(h: Hour[]): string {
  return h[0].time;                          // error: Object is possibly 'undefined'
}
export function waveText(h: Hour): string {
  return `${h.waveFt.toFixed(1)} ft`;        // error: 'h.waveFt' is possibly 'null'
}
export const bad: Hour = { time: "x", airF: 80, windMph: 5, gustMph: 9, rainPct: 0, uv: 5, code: 0 }; // error: waveFt missing
enum Mode { A }                              // error under erasableSyntaxOnly (Node can't strip enums)
export const m = Mode.A;
