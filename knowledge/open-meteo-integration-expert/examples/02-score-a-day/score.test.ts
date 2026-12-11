// Run: node --test score.test.ts   (Node 22+ built-in test runner, no dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreHour, scoreDay, type Hour } from "./score.ts";

const base = (time: string, o: Partial<Hour> = {}): Hour => ({
  time, precipProb: 10, cloud: 20, feelsF: 84, windMph: 6, gustMph: 12, code: 1, uv: 6, isDay: 1, waveFt: 1, waterF: 82, ...o,
});
const day = (o: (i: number) => Partial<Hour> = () => ({})) =>
  Array.from({ length: 9 }, (_, i) => base(`2026-12-12T${String(9 + i).padStart(2, "0")}:00`, o(i)));

test("perfect day is Great", () => {
  const d = scoreDay(day());
  assert.equal(d.score, 100); assert.equal(d.label, "Great"); assert.deepEqual(d.advisories, []);
});
test("thunder at 2 pm caps that hour at 15 and moves the best window to the morning", () => {
  const d = scoreDay(day(i => (i >= 5 ? { code: 95, precipProb: 70 } : {})));
  assert.ok(d.hourly[5]! <= 15);
  assert.equal(d.bestWindow.end, "2026-12-12T13:00");
  assert.equal(d.advisories[0]!.kind, "thunder");
});
test("gusts of 40 mph cap the hour at 30", () => assert.ok(scoreHour(base("t", { gustMph: 40 })) <= 30));
test("waves of 6 ft cap the hour at 35 and add a surf advisory", () => {
  assert.ok(scoreHour(base("t", { waveFt: 6.2 })) <= 35);
  assert.ok(scoreDay(day(() => ({ waveFt: 6.5 }))).advisories.some(a => a.kind === "surf"));
});
test("missing marine data renormalises instead of scoring zero", () => {
  assert.equal(scoreHour(base("t", { waveFt: null, waterF: null })), 100);
  assert.equal(scoreDay(day(() => ({ waveFt: null }))).marineMissing, true);
});
test("feels-like 105 °F gives a heat advisory and air sub-score 0", () => {
  const d = scoreDay(day(() => ({ feelsF: 105 })));
  assert.ok(d.advisories.some(a => a.kind === "heat")); assert.equal(d.score, 80);
});
test("UV 11 is an advisory only", () => {
  assert.equal(scoreHour(base("t", { uv: 11 })), 100);
  assert.ok(scoreDay(day(() => ({ uv: 11 }))).advisories.some(a => a.kind === "uv"));
});
