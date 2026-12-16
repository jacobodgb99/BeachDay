// Formatting for the forecast screens. Local Open-Meteo times ("2026-12-15T13:00") are fixed-width strings in America/New_York and are
// never parsed with `new Date()` (src/types/forecast.ts). Instants (fetchedAt) are formatted in America/New_York too: the beach is there.
import type { LocalDate, LocalDateTime } from "../types/forecast.ts";
import { t } from "./copy.ts";

const NY = "America/New_York";

/** "2026-12-15T13:00" -> "1 pm". */
export function hourLabel(time: LocalDateTime): string {
  const hour = Number(time.slice(11, 13));
  return t(hour < 12 ? "time.am" : "time.pm", { h: hour % 12 === 0 ? 12 : hour % 12 });
}

/** The window's `end` is its last hour, so the shown end is one hour later (forecast-flows.md 4.1). */
export function windowEndLabel(end: LocalDateTime): string {
  const hour = (Number(end.slice(11, 13)) + 1) % 24;
  return hourLabel(`${end.slice(0, 11)}${String(hour).padStart(2, "0")}:00`);
}

export function bestWindowText(start: LocalDateTime, end: LocalDateTime): string {
  return t("window.best", { start: hourLabel(start), end: windowEndLabel(end) });
}

const utcFmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "UTC" });
const weekdayShort = utcFmt({ weekday: "short" });
const weekdayLong = utcFmt({ weekday: "long" });
const monthDay = utcFmt({ month: "short", day: "numeric" });

/** A calendar date has no time zone: format it as UTC so the weekday never shifts. */
function calendar(date: LocalDate): Date {
  const [y = 1970, m = 1, d = 1] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
export const weekdayShortOf = (date: LocalDate): string => weekdayShort.format(calendar(date));
export const weekdayLongOf = (date: LocalDate): string => weekdayLong.format(calendar(date));
export const monthDayOf = (date: LocalDate): string => monthDay.format(calendar(date));

const nyDate = new Intl.DateTimeFormat("en-CA", { timeZone: NY, year: "numeric", month: "2-digit", day: "2-digit" });
/** Today's date at the beach, "2026-12-15". */
export const todayAtBeach = (nowMs: number): LocalDate => nyDate.format(new Date(nowMs));

export function addDays(date: LocalDate, n: number): LocalDate {
  const d = calendar(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "Today", "Tomorrow", or the weekday. */
export function dayName(date: LocalDate, today: LocalDate, style: "long" | "short" = "long"): string {
  if (date === today) return t("day.today");
  if (date === addDays(today, 1)) return t("day.tomorrow");
  return style === "long" ? weekdayLongOf(date) : weekdayShortOf(date);
}

const nyTime = new Intl.DateTimeFormat("en-US", { timeZone: NY, hour: "numeric", minute: "2-digit", hour12: true });

/** "7:42 am" at the beach, with the am/pm words from the copy deck. */
function clockText(when: Date): string {
  const parts = nyTime.formatToParts(when);
  const part = (type: string): string => parts.find((p) => p.type === type)?.value ?? "";
  return t(part("dayPeriod").toLowerCase() === "pm" ? "time.pm" : "time.am", { h: `${part("hour")}:${part("minute")}` });
}
const nyWeekday = new Intl.DateTimeFormat("en-US", { timeZone: NY, weekday: "short" });

/** "just now", "5 min ago", "3 h ago", "Mon at 7:42 am" (forecast-flows.md section 6). */
export function agoText(fetchedAtIso: string, nowMs: number): string {
  const at = Date.parse(fetchedAtIso);
  if (!Number.isFinite(at)) return t("time.justNow");
  const minutes = Math.max(0, Math.floor((nowMs - at) / 60_000));
  if (minutes < 1) return t("time.justNow");
  if (minutes < 60) return t("time.minAgo", { n: minutes });
  if (minutes < 24 * 60) return t("time.hourAgo", { n: Math.floor(minutes / 60) });
  const when = new Date(at);
  return t("time.dayAt", { day: nyWeekday.format(when), time: clockText(when) });
}

const unitFmt = (unit: string, maxFrac = 0) => new Intl.NumberFormat("en-US", { style: "unit", unit, unitDisplay: "short", maximumFractionDigits: maxFrac });
export const fmtMph = (n: number): string => unitFmt("mile-per-hour").format(n);
export const fmtFeet = (n: number): string => unitFmt("foot", n < 10 ? 1 : 0).format(n);
export const fmtF = (n: number): string => unitFmt("fahrenheit").format(n);
export const fmtPct = (n: number): string => `${Math.round(n)}%`;
