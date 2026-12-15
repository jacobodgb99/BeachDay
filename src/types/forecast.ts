// Forecast and score contract. Source: docs/01-use-case-and-beach-score.md §2, §4 and §5; D-002.
// Owner: software-architect (Ellis). Implemented by open-meteo-integration-expert (Isobel) in src/api/** and
// src/score/**; rendered by frontend-engineer (Remy) in src/ui/**.
// Types only. Units are imperial (°F, mph, inch, ft). Local times are America/New_York wall-clock strings exactly
// as Open-Meteo returns them with `timezone=America/New_York` (no offset, no "Z"); never parse them with `new Date()`.
// The score carries no wording: reasons and advisories are structured, and the copy deck (src/copy, Wren) words them.
// That keeps D-002 ("never safe to swim") in one reviewed place, and tests pin numbers, not sentences.

/** "2026-12-15" (local date). */
export type LocalDate = string;
/** "2026-12-15T13:00" (local hour, Open-Meteo `hourly.time`). */
export type LocalDateTime = string;

// ─── Beaches: public/data/beaches.json → readonly Beach[] ───────────────────

/** One curated beach (doc 01 §5 schema). Coordinates are hand-checked before release. */
export interface Beach {
  readonly id: string;                         // "fort-lauderdale"; stable, used in URLs and storage
  readonly name: string;                       // "Fort Lauderdale Beach"
  readonly county: string;                     // "Broward"
  readonly coast: "atlantic" | "gulf";
  readonly lat: number;                        // the beach itself (forecast API)
  readonly lon: number;
  readonly marineLat: number;                  // a checked point just offshore (marine API, cell_selection=sea)
  readonly marineLon: number;
  readonly nwsSurfZoneUrl: `https://${string}`; // D-002: "Official rip current forecast (National Weather Service)"
  readonly notes?: string;
}

// ─── Normalised forecast (src/api output) ───────────────────────────────────

/**
 * One hour, forecast and marine joined on `time`.
 * Forecast fields are numbers: an hour with a missing forecast value is dropped by the normaliser, not guessed.
 * Marine fields are `number | null`: null cells and far grid cells are normal (doc 01 §2.5), and the score
 * renormalises without them.
 */
export interface HourlyPoint {
  readonly time: LocalDateTime;
  readonly tempF: number;          // temperature_2m
  readonly feelsF: number;         // apparent_temperature
  readonly precipProb: number;     // precipitation_probability, % (preceding hour)
  readonly precipIn: number;       // precipitation, inch (preceding hour sum)
  readonly code: number;           // weather_code (WMO)
  readonly cloud: number;          // cloud_cover, %
  readonly windMph: number;        // wind_speed_10m
  readonly gustMph: number;        // wind_gusts_10m (preceding hour max)
  readonly windDirDeg: number;     // wind_direction_10m, degrees the wind comes from
  readonly uv: number;             // uv_index
  readonly isDay: 0 | 1;           // is_day
  readonly waveFt: number | null;      // wave_height
  readonly swellFt: number | null;     // swell_wave_height
  readonly wavePeriodS: number | null; // wave_period
  readonly waterF: number | null;      // sea_surface_temperature
}

/** One local day. Daily values are for display only; the score uses `hours` (doc 01 §2.1 design note). */
export interface DayForecast {
  readonly date: LocalDate;
  readonly sunrise: LocalDateTime;
  readonly sunset: LocalDateTime;
  readonly uvMax: number | null;
  readonly tempMaxF: number | null;
  readonly precipProbMax: number | null;
  readonly code: number | null;               // daily weather_code (most severe of the day)
  readonly hours: readonly HourlyPoint[];      // every hour Open-Meteo returned for this date, in order
}

/** Which marine grid cell answered, and how far it is from the beach. */
export type MarineSource =
  | { readonly state: "ok"; readonly cellLat: number; readonly cellLon: number; readonly distanceKm: number }
  | { readonly state: "far"; readonly cellLat: number; readonly cellLon: number; readonly distanceKm: number } // > ~10 km: "marine data from ~X km away"
  | { readonly state: "missing" };              // request failed or every value is null

export interface BeachForecast {
  readonly beachId: string;
  readonly fetchedAt: string;                   // ISO 8601 UTC instant, for "updated X min ago" and the offline state
  readonly marine: MarineSource;
  readonly days: readonly DayForecast[];        // 5–7 days, today first
}

// ─── Score (src/score output) ───────────────────────────────────────────────

/** Doc 01 §4.4: ≥ 80 Great · 60–79 Good · 40–59 Fair · < 40 Poor. Always shown as text, not only colour. */
export type ScoreLabel = "Great" | "Good" | "Fair" | "Poor";

/** The weighted sub-scores of doc 01 §4.2. */
export type ScoreFactor = "rain" | "sky" | "air" | "wind" | "waves" | "water";

/** The hard caps of doc 01 §4.3. */
export type ScoreCap = "thunder" | "gusts" | "surf";

/** Advisories of doc 01 §4.3, plus "marine_far" / "marine_missing" for the S7 marine states. */
export type AdvisoryKind = "thunder" | "heat" | "uv" | "fog" | "surf" | "marine_far" | "marine_missing";

/** One explanation line, e.g. wind 18 mph. The copy deck words it; `subScore` says good (→ 1) or bad (→ 0). */
export interface ScoreReason {
  readonly factor: ScoreFactor;
  readonly value: number;            // in the factor's unit: % for rain/sky, °F for air/water, mph, ft
  readonly subScore: number;         // 0–1
  readonly from: LocalDateTime | null; // when it starts to matter ("rain likely after 2 pm"); null for all window
}

export interface Advisory {
  readonly kind: AdvisoryKind;
  readonly value: number | null;     // peak UV, peak feels-like °F, peak wave ft, distance km; null if none applies
  readonly from: LocalDateTime | null; // first hour it applies; null for whole day / not time-bound
}

export interface TimeWindow {
  readonly start: LocalDateTime;     // first hour of the window
  readonly end: LocalDateTime;       // last hour of the window (inclusive)
}

export interface HourScore {
  readonly time: LocalDateTime;
  readonly score: number;            // 0–100, integer, after caps
  readonly caps: readonly ScoreCap[];
}

/** A scored day. Exists only when the beach window has a run of ≥ 3 scorable hours. */
export interface ScoreResult {
  readonly score: number;            // 0–100, integer: average of bestWindow
  readonly label: ScoreLabel;
  readonly bestWindow: TimeWindow;   // best run of ≥ 3 consecutive hours (doc 01 §4.1)
  readonly fullDayAvg: number;       // 0–100, average over the whole beach window
  readonly reasons: readonly ScoreReason[];   // most important first
  readonly advisories: readonly Advisory[];   // each kind at most once
  readonly caps: readonly ScoreCap[];         // caps applied to any hour of the beach window
  readonly marineUsed: boolean;      // false: waves/water dropped and weights renormalised
}

export interface DayScore {
  readonly date: LocalDate;
  readonly result: ScoreResult | null;   // null: fewer than 3 scorable hours in the window (UI shows "no score")
  readonly hours: readonly HourScore[];  // the beach-window hours, in order
}
