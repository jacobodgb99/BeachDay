// What the screen shows for a forecast: today at the beach, the days still to come, their scores, and which day is selected by default.
// Pure (no DOM). Times: Open-Meteo local strings are compared as strings, never parsed.
import { localNowHour, scoreForecast } from "../../score/score.ts";
import type { BeachForecast, DayForecast, DayScore, LocalDate } from "../../types/forecast.ts";
import { todayAtBeach } from "../format.ts";

export interface DayEntry {
  readonly date: LocalDate;
  readonly day: DayForecast;
  readonly score: DayScore;
}

export interface ForecastModel {
  readonly today: LocalDate;
  readonly entries: readonly DayEntry[];
  /** The day to show when nothing was picked: today, or tomorrow once today's beach hours are over. */
  readonly defaultDate: LocalDate | null;
  /** Today's beach hours are over, so the default day is tomorrow (day.afterHours). */
  readonly afterHours: boolean;
}

export function buildModel(forecast: BeachForecast, nowMs: number): ForecastModel {
  const today = todayAtBeach(nowMs);
  const days = forecast.days.filter((d) => d.date >= today);
  const scores = scoreForecast({ ...forecast, days }, { notBefore: localNowHour(nowMs) });
  const entries: DayEntry[] = [];
  days.forEach((day, i) => {
    const score = scores[i];
    if (score) entries.push({ date: day.date, day, score });
  });
  const first = entries[0];
  const afterHours = first !== undefined && first.date === today && first.score.hours.length === 0 && entries.length > 1;
  return { today, entries, defaultDate: afterHours ? (entries[1]?.date ?? null) : (first?.date ?? null), afterHours };
}
