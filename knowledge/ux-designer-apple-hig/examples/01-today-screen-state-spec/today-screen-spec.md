# Today screen: flow and state spec (worked example)

Owner: Wren (UX). Visuals: Sable. Build: frontend-engineer. Tests: qa-engineer.
Decisions it follows: D-001 (browser calls Open-Meteo), D-002 (NWS link, never "safe to swim").
HIG sources: layout, loading, feedback, alerts, tab bars, sheets, writing (see `../../docs/`).

## 1. Job to be done
"I'm deciding in a few seconds, outdoors and often one-handed, whether today (or which day this week) is worth going to *this* beach, and when."

## 2. Content order (most important first, HIG Layout)
1. Beach name (button → beach picker sheet)
2. **Verdict word + score**, e.g. "Great · 86". The word always appears; the colour is only extra.
3. Best window: "Best 10 AM–2 PM"
4. Up to 3 reasons, worst first: "Gusts to 24 mph after 3 PM"
5. Advisories (UV, heat, thunderstorms), each with an action
6. "Official rip current forecast (National Weather Service)" link, and "Obey beach flags and lifeguards."
7. Disclosure: Hourly details (chart plus table)
8. Footer: "Updated 5 min ago" (status) · "Weather data by Open-Meteo.com"

## 3. States (all must be designed, built and tested)
| # | State | Trigger | Shows | Announce | Primary action |
|---|---|---|---|---|---|
| S1 | First load | No cache | 3 skeleton cards + "Loading forecast" | status | none |
| S2 | Loaded | Both APIs OK | Section 2 order | none | Change beach |
| S3 | Refreshing | Cache present, fetch running | S2 + "Updating…" | status | none |
| S4 | Offline + cache | `navigator.onLine` false or fetch fails offline | S2 + "Offline · Updated 3 h ago" | status | none |
| S5 | Offline, no cache | Same, no cache | "You're offline. Connect to load the forecast." + **Try again** | alert | Try again |
| S6 | API error + cache | 429/5xx | S2 + "Couldn't refresh. Showing earlier forecast." | status | none |
| S7 | Marine missing | Marine nulls or far cell (>10 km) | Score from weather only + "Wave data unavailable for this beach today" | none | none |
| S8 | Stale | Cache older than 3 h | Stamp in warning style + "Old forecast" | none | Pull to refresh **and** Refresh button |
| S9 | Thunderstorm cap | WMO 95–99 in window | Verdict capped at "Poor" + "Thunderstorms likely 2–5 PM. Leave the beach when you hear thunder." | none | none |

No alerts at launch (HIG: "Avoid showing an alert when your app starts"). S4 and S6 follow the HIG pattern of "cached or placeholder data and a nonintrusive label".

## 4. Interaction rules
- Every tap target is at least 44×44 CSS px. Day swiping also has Previous/Next buttons (WCAG 2.5.7). The sheet grabber is a button.
- The beach picker is a sheet (`<dialog>`, medium detent first). Close is always visible. Selecting a beach closes the sheet and moves focus to the beach name button.
- The tab bar (Today · Week · Beaches) stays visible except under a modal sheet. Focused items are never hidden behind it (WCAG 2.4.11).

## 5. Acceptance criteria (QA turns these into tests)
- **AC1** Given cached data older than 3 h and no network, when the app opens, then I see the cached verdict, "Offline · Updated 3 h ago" and "Old forecast", and no alert dialog appears.
- **AC2** Given marine data is null for Fort Lauderdale, when the forecast loads, then the score still shows and "Wave data unavailable for this beach today" is visible.
- **AC3** On every state, no text says "safe to swim" or "safe", and the NWS link is present with its exact text.
- **AC4** With VoiceOver, the first announcement after load is the beach name heading, then "Great, score 86 of 100".
- **AC5** At 200 % text size, nothing is truncated and no horizontal scrolling appears at 320 px width.
