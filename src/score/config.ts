// Beach Day scoring thresholds: ONE place, so tests can pin them and the scoring agent can tune them.
// Spec: docs/01-use-case-and-beach-score.md §4. Every change here ships with updated tests in tests/unit/score/
// and a note in the changed row saying whether the threshold is (official) or (product).
//
// (official) = taken from a published standard: WMO weather-code table (thunder 95/96/97/99, fog 45/48),
//              NWS heat index (danger from 103 °F), EPA UV Index scale (very high from 8).
// (product)  = our own design choice, tune it with users.

import type { ScoreCap, ScoreFactor, ScoreLabel } from "../types/forecast.ts";

export type Anchor = readonly [x: number, y: number];

/** Piecewise-linear sub-score curves: [input, sub-score 0..1], x ascending. Clamped outside the first and last anchor. */
export const CURVES: Readonly<Record<ScoreFactor, readonly Anchor[]>> = {
  rain: [[15, 1], [40, 0.5], [70, 0]], // precipitation_probability, %  (product)
  sky: [[30, 1], [60, 0.5], [90, 0]], // cloud_cover, %  (product)
  // apparent_temperature, °F: great 80-90, meh 72 and 96 (product); 0 at <= 64 (product) and >= 103 (official, NWS heat danger)
  air: [[64, 0], [72, 0.5], [80, 1], [90, 1], [96, 0.5], [103, 0]],
  wind: [[10, 1], [15, 0.5], [22, 0]], // wind_speed_10m, mph  (product; Beaufort force 3-5 as a guide)
  waves: [[2, 1], [3.5, 0.5], [6, 0]], // wave_height, ft  (product)
  water: [[68, 0], [73, 0.5], [78, 1], [86, 1], [90, 0.8]], // sea_surface_temperature, °F  (product)
};

/** Weights (product). They sum to 1.0 with marine data; without marine they are renormalised over what is present. */
export const WEIGHTS: Readonly<Record<ScoreFactor, number>> = {
  rain: 0.25,
  sky: 0.1,
  air: 0.2,
  wind: 0.15,
  waves: 0.15,
  water: 0.15,
};

/** Order used to break ties between reasons and to keep output stable. */
export const FACTOR_ORDER: readonly ScoreFactor[] = ["rain", "sky", "air", "wind", "waves", "water"];

/** Hard caps on an hour's score. */
export const CAP_RULES = {
  /** WMO codes 95, 96, 97, 99; hour <= 15  (official guidance: leave the beach at the first thunder; cap value is product). */
  thunder: { codes: [95, 96, 97, 99] as readonly number[], max: 15 },
  /** wind_gusts_10m >= 35 mph; hour <= 30  (product). */
  gusts: { mph: 35, max: 30 },
  /** wave_height >= 6 ft; hour <= 35 and "high surf" advisory  (product; the NWS issues its own High Surf Advisories). */
  surf: { ft: 6, max: 35 },
} as const;

/** Advisory thresholds. */
export const ADVISORY_RULES = {
  /** apparent_temperature >= 103 °F: heat danger  (official, NWS heat index). Sub-score for air is 0 from here. */
  heatF: 103,
  /** uv_index >= 8: very high  (official, EPA UV Index scale). Advisory only, no score change. */
  uv: 8,
  /** WMO 45 and 48: fog  (official WMO table). */
  fogCodes: [45, 48] as readonly number[],
} as const;

/** The beach window of doc 01 §4.1 (product): hours from max(sunrise, 09:00) to min(sunset, 18:00) with is_day = 1. */
export const WINDOW_RULES = {
  earliestHour: 9,
  latestHour: 18,
  /** Best window = best run of at least this many consecutive hours. */
  minRunHours: 3,
} as const;

/** A reason says "this factor is bad" below this sub-score, and `from` marks the first such hour. (product) */
export const BAD_SUB_SCORE = 0.5;

/** Labels (product): >= 80 Great, 60-79 Good, 40-59 Fair, < 40 Poor. */
export const LABEL_MIN: ReadonlyArray<readonly [min: number, label: ScoreLabel]> = [
  [80, "Great"],
  [60, "Good"],
  [40, "Fair"],
  [0, "Poor"],
];

/** Fixed order for caps in output. */
export const CAP_ORDER: readonly ScoreCap[] = ["thunder", "gusts", "surf"];

/** Which thresholds are official and which are product choices (pinned by a test so a change is deliberate). */
export const THRESHOLD_SOURCES = {
  thunderCodes: "official",
  fogCodes: "official",
  heatF: "official",
  uv: "official",
  airDangerAnchor103: "official",
  curves: "product",
  weights: "product",
  thunderCapMax: "product",
  gustCap: "product",
  surfCap: "product",
  window: "product",
  labels: "product",
} as const;
