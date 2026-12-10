---
name: beach-day-scoring
description: "Apply and change the Beach Day scoring model: hourly sub-scores and weights, best window, thunderstorm/gust/surf caps, UV and heat advisories, labels, and weather-safety wording. Use when changing src/score, explaining a score, writing safety copy or reviewing thresholds."
---

# Beach-day scoring and weather safety (E4)

Owner: open-meteo-integration-expert. Shared by: ux-designer-apple-hig, qa-engineer, security-expert. Full spec: `docs/01-use-case-and-beach-score.md` §3–4.

## Window
Hours from `max(sunrise, 9:00)` to `min(sunset, 18:00)` with `is_day = 1`. Score each hour 0–100. **Best window** = best run of ≥ 3 consecutive hours; day score = its average. Also report the full-day average.

## Sub-scores (linear between anchors) and weights *(product)*
| Factor | Great (1.0) | Meh (0.5) | Bad (0.0) | Weight |
|---|---|---|---|---|
| Rain `precipitation_probability` | ≤ 15 % | 40 % | ≥ 70 % | 0.25 |
| Sky `cloud_cover` | ≤ 30 % | 60 % | ≥ 90 % | 0.10 |
| Air `apparent_temperature` °F | 80–90 | 72 / 96 | ≤ 64 / ≥ 103 | 0.20 |
| Wind `wind_speed_10m` mph | ≤ 10 | 15 | ≥ 22 | 0.15 |
| Waves `wave_height` ft | ≤ 2 | 3.5 | ≥ 6 | 0.15 |
| Water `sea_surface_temperature` °F | 78–86 | 73 | ≤ 68 | 0.15 |
Marine missing → drop waves/water, renormalise, flag "marine data unavailable".

## Caps and advisories
- Thunder codes 95/96/97/99 → hour ≤ 15, "Lightning risk: leave the beach when you hear thunder" (NWS).
- Gusts ≥ 35 mph → ≤ 30. Waves ≥ 6 ft → ≤ 35, "High surf: dangerous swimming".
- Feels-like ≥ 103 °F → heat advisory (NWS), air sub-score 0.
- UV ≥ 8 → advisory only (EPA bands: 3–5 moderate, 6–7 high, 8–10 very high, 11+ extreme). Fog 45/48 → advisory.

## Labels
≥ 80 Great · 60–79 Good · 40–59 Fair · < 40 Poor — always text **and** colour.

## Safety wording (hard rules)
- **Never** say or imply "safe to swim". Rip currents can't be forecast from Open-Meteo.
- Always show "Swim near a lifeguard and obey beach flags" and the link "Official rip current forecast (National Weather Service)" to the beach's `nwsSurfZoneUrl` (D-002).
- Florida flags: green low, yellow medium, red high, double red water closed, purple dangerous marine life.
