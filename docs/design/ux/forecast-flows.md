# Forecast flows, states and copy

Owner: Wren (UX). Visuals: Sable (`docs/design/visual/**`). Build: Remy (`src/ui/**`). Score and data: Isobel. Tests: Tess.
Status: **design for build wave 2**, written 2026-12-15. It follows D-001 (the browser calls Open-Meteo), D-002 (the NWS link, never "safe to swim") and `docs/design/ux/auth-flows.md` for the Account sheet.
Copy: every string is a key in `src/copy/en.json` (this file), `src/copy/auth.en.json` and `src/copy/pages.en.json`. Reasons and advisories are keyed by the codes in `src/types/forecast.ts`. The worked example this grew from: `knowledge/ux-designer-apple-hig/examples/01-today-screen-state-spec/`.

## 1. The short version

1. **The answer comes first:** beach name, then "Great · 86", then "Best 9 am–1 pm", then up to three reasons, then warnings, then the safety block. A person on the sand with one bar of signal gets the answer in the first screenful.
2. **No account, no sign-up, no tutorial, no alert at launch.** The only first-run step is choosing a beach.
3. **Every state is designed:** loading, empty, error, offline, old data, missing wave data (section 6).
4. **The score is about comfort.** A good score never says or implies the water is safe. Every beach shows "Swim near a lifeguard and obey beach flags." and the link "Official rip current forecast (National Weather Service)" (D-002).
5. **No gesture is required.** Every swipe has a button. Every tap target is at least 44 × 44 px.
6. **Colour is never the only signal.** Score = word + number + colour. Warnings = icon + title + text.

## 2. Screen map

| Surface | What it is | Opens from | Closes with |
|---|---|---|---|
| **Today** (tab) | The answer for the chosen beach | Launch; tab bar | n/a |
| **Days** (tab) | Next 5 days, today first, one row each | Tab bar | n/a |
| **Beaches** (tab) | Every beach, grouped by county; the chosen one is marked | Tab bar | n/a |
| **Beach picker** (sheet) | The same beach list as the Beaches tab, in a `<dialog>` | The beach name button on Today and Days | Close button, Esc, or choosing a beach |
| **Day detail** (sheet) | One day's full card (same layout as Today) with Previous day and Next day buttons | A row in Days | Close button, Esc |
| **About the score** (sheet) | Five short lines, the flag colours and a link to `/how-it-works/` | "About the score" link under the verdict | Close button, Esc |
| **Account** (sheet) | Sign-in and account (`auth-flows.md`) | The Account button, top trailing corner | Close button, Esc |
| **Install card** | Inline card at the end of Today (section 8) | Appears after the second visit | "Not now" |
| **Update toast** | A small status bar above the tab bar (section 9) | A new service worker is waiting | "Reload" or "Later" |
| **Footer** | "How it works · Resources · Setup guide" and the Open-Meteo credit | Bottom of every page | n/a |
| **`public/offline.html`** | The static fallback when even the app shell isn't cached | Service worker | Try again |

Tab labels: **Today · Days · Beaches** (`tab.today`, `tab.days`, `tab.beaches`). The old example said "Week". The forecast is 5 days, so "Week" would promise two days we don't have. The key is now `tab.days`.
The tab bar stays visible except under a modal sheet. Focused items are never hidden behind it (WCAG 2.4.11): `scroll-padding-bottom` equals the bar height.
In the installed app there is no Back button. Every sheet has a visible Close (`action.close`).

## 3. First run and remembering the beach

| Step | What happens |
|---|---|
| Launch, no beach stored | **Today shows the picker inline, not an alert and not a sheet:** heading `beach.pick.title`, intro `beach.pick.intro`, then the beach list, then the button `beach.pick.location`. The tab bar is visible. Nothing else loads. |
| A beach is chosen | The id is saved in `localStorage` (key `beachday.beachId`, Remy may rename it). Today loads for that beach. Focus moves to the beach name heading. |
| Next launch | The stored beach opens straight away, with the cached forecast shown at once (section 6). |
| Change beach | Tap the beach name (or the Beaches tab). Choosing a beach closes the sheet, saves it and moves focus to the beach name button. |
| Stored id no longer in `beaches.json` | Treated as first run. No error. |
| `localStorage` blocked (private mode) | The app works for the session. Nothing is shown about it. |
| `beaches.json` fails to load | `beach.pick.loadFailed` and the button `action.tryAgain`. |

**Use my location** is optional (doc 03 §8). It asks for permission only when tapped, never at launch (HIG, Onboarding). While waiting: `beach.pick.locating` (status). Result: the nearest beach is chosen, and the app says nothing more. Failures stay in the picker: permission refused `beach.pick.locationDenied`; no fix `beach.pick.locationFailed`; farther than about 60 miles from every beach `beach.pick.locationFar`. The position is compared with `beaches.json` in the browser and is never sent anywhere (the privacy text on `/how-it-works/` says so). Remy may ship the first release without this button; the copy is ready.

3.3.7 Redundant entry: the beach is never asked twice.

## 4. Today

### 4.1 Order of content (HIG Layout: most important first)

```
+--------------------------------------+
| South Beach (Miami Beach)  v    [Acct]|  h1 = button that opens the picker; Account button
| Updated 5 min ago        [Refresh]   |  status line + Refresh button
|                                      |
|  Great · 86                          |  verdict word + number, colour is extra
|  Best 9 am–1 pm        About the score|
|                                      |
|  Why this score                      |
|  - Low chance of rain (10%)          |  up to 3 reasons
|  - Light wind (6 mph)                |
|  - Water 81°F                        |
|                                      |
|  [!] Lightning risk                  |  warnings, only if present
|      Thunderstorms likely from 3 pm. |
|      Leave the beach when you hear..|
|                                      |
|  Swim near a lifeguard and obey      |  safety block, always
|  beach flags.                        |
|  Official rip current forecast (NWS) |
|  A high score is about comfort. ...  |
|                                      |
|  v Hourly details                    |  disclosure: chart + table
|                                      |
|  [Install card, from the 2nd visit]  |
|  How it works · Resources · Guide    |
|  Weather data by Open-Meteo.com      |
+--------------------------------------+
| Today        Days        Beaches     |  tab bar
+--------------------------------------+
```

1. **Beach name** (`<h1>` containing a button, accessible name `beach.change.a11y`).
2. **Status line** (one `role="status"`, section 6) and the **Refresh** button (`header.refresh`, accessible name `header.refresh.a11y`, 44 × 44).
3. **Verdict and score** `score.display` ("Great · 86"). Screen reader: `score.a11y` ("Great, score 86 of 100"). The label is `verdict.great|good|fair|poor` from `ScoreResult.label`.
4. **Best window** `window.best`. `TimeWindow.end` is the *last hour* of the window, so the shown end is `end + 1 hour`: a window of 09:00 to 12:00 reads "Best 9 am–1 pm". Times are "9 am", America/New_York, never parsed with `new Date()` (types file).
5. **About the score** link (`about.link`), always directly under the verdict, on Today and in every day detail (WCAG 3.2.6 consistent help).
6. **Reasons**, heading `reasons.title`, at most three (4.2).
7. **Warnings** (4.3).
8. **Safety block** (4.4).
9. **Hourly details** disclosure `hourly.title` (4.5).
10. Install card (section 8), footer (section 10).

### 4.2 Reasons (`ScoreResult.reasons`, already ordered most important first)

Show the first three. Each is a line with an icon that is hidden from screen readers and text that carries the meaning. The key comes from `factor` and `subScore`:

| Tier | Rule | Key |
|---|---|---|
| good | `subScore` ≥ 0.8 | `reason.<factor>.good` |
| meh | 0.35 ≤ `subScore` < 0.8 | `reason.<factor>.meh` |
| bad | `subScore` < 0.35 | `reason.<factor>.bad` |

Exceptions:
- **air**: no meh or bad keys. Below the good tier, `value` > 85 gives `reason.air.hot`, else `reason.air.cold`. `{f}` is the feels-like value.
- **water**: below the good tier, `value` > 86 gives `reason.water.warm`; else 0.35 ≤ `subScore` gives `reason.water.cool`; else `reason.water.cold`.
- **rain, bad tier**: `from` not null gives `reason.rain.bad` with `{time}` (the hour, "3 pm"); `from` null gives `reason.rain.bad.noTime`.
- Placeholders: `{pct}` percent, `{mph}`, `{ft}`, `{f}` are rounded whole numbers; `{ft}` may keep one decimal below 10.
- **Gusts** are a cap, not a factor. When `ScoreResult.caps` includes `gusts`, the line `cap.gusts` goes first and takes one of the three places. Thunder and big-surf caps already have a warning (4.3), so `cap.thunder` and `cap.surf` are used only in the About sheet and hourly details, never as a reason line.
- When `marineUsed` is false there are no waves or water lines.

### 4.3 Warnings (`ScoreResult.advisories`)

Each advisory is a block with an icon, a title and a body, in the order thunder, surf, heat, uv, fog, then the two marine notes. Warning blocks use a text label plus an icon (WCAG 1.4.1). They are static text, not alerts, and are never announced at load.

| `kind` | Title key | Body key and values |
|---|---|---|
| `thunder` | `advisory.thunder.title` | `from` set: `advisory.thunder.body` with `{time}`. `from` null: `advisory.thunder.body.allDay` |
| `surf` | `advisory.surf.title` | `advisory.surf.body`, `{ft}` = `value` |
| `heat` | `advisory.heat.title` | `advisory.heat.body`, `{f}` = `value` |
| `uv` (value ≥ 8) | `value` < 11: `advisory.uv.title`; ≥ 11: `advisory.uv.extreme.title` | `advisory.uv.body` or `advisory.uv.extreme.body`, `{uv}` = `value` |
| `fog` | `advisory.fog.title` | `advisory.fog.body` |
| `marine_missing` | `advisory.marine_missing.title` ("Wave data unavailable for this beach today") | `advisory.marine_missing.body` ("The score uses weather only.") |
| `marine_far` | `advisory.marine_far.title` ("Wave data is from offshore") | `advisory.marine_far.body`, `{mi}` = `value` km × 0.621, rounded. Says the ocean spot is far and that waves there may differ from the beach (changed 2026-12-16: the data doesn't show that they are higher, Isobel's review). |

The two marine notes use the quiet "info" style, not the warning style: they are not a danger.
Every warning says what to do (the thunder, heat and UV bodies do). The thunder text is the fixed safety line from `ux-content-design`.

### 4.4 The safety block (every beach, every state that shows a forecast)

1. `notice.flags`: "Swim near a lifeguard and obey beach flags." (D-002, fixed).
2. The link `link.rip`: "Official rip current forecast (National Weather Service)" to the beach's `nwsSurfZoneUrl`. Opens in a new tab (`target="_blank"`, `rel="noopener noreferrer"`), shows an external-link icon, and its accessible name is `link.external.a11y` with that label ("…, opens in a new tab"). The visible label stays at the start of the name (WCAG 2.5.3).
3. `notice.scoreMeaning`: "A high score is about comfort. It can't tell you about rip currents."
4. `marine.source` ("Wave and water estimates from Open-Meteo") in footnote size whenever wave or water lines are shown.

Nothing on any screen says "safe", "no danger" or "no rip currents". The copy lint enforces it.
The flag colours ("Green: low hazard." and the rest) live in the About sheet, with `about.flags.note`: "A beach with no flags can still have hazards."

### 4.5 Hourly details (disclosure)

Collapsed by default (HIG progressive disclosure). Inside:
- A text summary first (`chart.summary.best`, then `chart.summary.rain` or `chart.summary.rainLow`).
- The chart: SVG, `role="img"`, `aria-label` `chart.label`. The best window is a highlighted band labelled `chart.band.best`. Time axis "9 am". Colour is never the only cue: bands carry text and the line carries values.
- A data table (`hourly.table.caption`; columns `hourly.col.*`: Time, Score, Rain, Clouds, Wind, Waves, Water, Feels like) that is visually hidden only if Sable's design needs space; it is never removed. Units for screen readers: `unit.mph.a11y`, `unit.ft.a11y`, `unit.f.a11y`.
- No horizontal swipe is needed. If the chart scrolls, Previous and Next buttons are provided (WCAG 2.5.7).

### 4.6 After the beach hours

The beach window ends at 6 pm, or sunset if that is earlier. After it ends, Today shows tomorrow's card with the line `day.afterHours` and a button `day.seeToday` that opens today in the day detail sheet. The heading becomes "Tomorrow" (`day.tomorrow`). No new scoring logic is needed: it is the next entry in `days`. If a day has `result: null` (fewer than three scorable hours), the card shows `score.none` and `window.none`, and the safety block.

## 5. Days and day detail

**Days tab:** heading `days.title` ("Next 5 days"). Five rows, today first. Each row is one button (≥ 44 px, usually 64 px tall):

| Part | Content |
|---|---|
| Day | `day.today`, `day.tomorrow`, then the weekday ("Sat") |
| Verdict and score | `score.display` |
| Best window | `window.best` |
| Warning icons | small icons with text names for thunder, surf, heat, uv, fog, never colour alone |

Screen reader name: `days.row.a11y` ("Saturday: Great, score 86 of 100, best 9 am to 1 pm"); with no score `days.row.noScore.a11y`.
Activating a row opens the **day detail** sheet: the same card as Today (sections 4.1 to 4.5) for that day, plus **Previous day** (`day.prev`) and **Next day** (`day.next`) buttons at the bottom of the sheet (the swipe alternative, WCAG 2.5.7). At the ends the button is `disabled`. Focus goes to the sheet heading on open and returns to the row on close.

## 6. States

All of these exist for Today, and for Days and the day detail where a forecast is shown.

| # | State | Trigger | Shows | Announced | Action |
|---|---|---|---|---|---|
| S0 | First run | No beach stored | Inline picker (section 3) | none | Choose a beach |
| S1 | Loading, no cache | First load for this beach | Three skeleton cards; hidden text `status.loading` | status | none |
| S1b | Slow | S1 for more than 10 s | Same plus `status.slow` | status | none |
| S2 | Loaded | Both requests answered | Section 4 | none | Change beach, Refresh |
| S3 | Refreshing, cache shown | Fetch running over a cached forecast | S2 plus `status.updating` | status | none |
| S4 | Offline, cache | `navigator.onLine` false, or fetch fails while offline | S2 plus `status.offline` ("Offline · Updated 3 h ago") | status | Refresh |
| S5 | Offline, no cache | Same, no cache | `error.offlineNoCache` and **Try again** | alert | Try again |
| S6 | Error, cache | `OpenMeteoError` over a cached forecast (not `aborted`) | S2 plus the `error.openmeteo.<kind>.status` line (see the kind table below). `status.refreshFailed` is the generic fallback. | status | Refresh |
| S6b | Error, no cache | `OpenMeteoError` with no cached forecast, online | `error.noCache.title`, `error.openmeteo.<kind>.body`, **Try again** | alert | Try again |
| S6c | Rate limited, no cache | kind `rate_limited` | Same as S6b with `error.openmeteo.rate_limited.body` | alert | Try again |
| S7 | Marine far or missing | `marine.state` is `far` or `missing` | S2 plus the marine note (section 7). `far`: the score uses the data. `missing`: weather only. | none | none |
| S8 | Old forecast | `isStale(forecast, now, 3 h)` | S2 with the stamp in warning style and the word `status.stale` ("Old forecast") | none | Refresh |
| S9 | Thunder | Advisory `thunder` | S2 with the thunder warning first | none | none |
| S10 | No score for a day | `result` is null | `score.none`, `window.none`, safety block | none | none |
| S11 | Refresh succeeded by button | After a manual refresh | `status.refreshed` replaces the status for 3 s | status | none |

Rules:
- **One status line, one live region** (`role="status"`, polite, in the DOM before it fills). Only one message at a time. Priority: S3 updating, then S4 offline, then S6 refresh failed, then S11, then "Updated {ago}" (`status.updated`). The "Old forecast" word (S8) is a separate, non-live badge next to the stamp.
- **A failed refresh never removes the old forecast.** S4 and S6 keep it on screen: this is the HIG pattern "cached data and a nonintrusive label" for startup problems.
- **No alert dialog, banner or sheet at launch** for any of these. Only S5, S6b and S6c use `role="alert"`, because the person must act and there is nothing else on screen.
- `{ago}`: under 1 minute `time.justNow`; under 60 minutes `time.minAgo`; under 24 hours `time.hourAgo`; older `time.dayAt` ("Mon at 7:42 am").
- **When data is fetched:** on open, on tab focus if the data is older than 30 minutes (doc 03 §8), and on the Refresh button. Pull-to-refresh is optional and never the only way.
- **Stale** is cache age over 3 hours: `isStale(forecast, Date.now(), 3 * 60 * 60 * 1000)`. The library default (`FORECAST_TTL_MS`, 30 min) is the **refetch** trigger, not the "Old forecast" label. The cache is the forecast stored by the service worker or the app, stamped with `fetchedAt`.
- Both Open-Meteo requests run in parallel. If the forecast request fails, there is no score (S6 or S6b). If only the marine request fails, the result is S7, not an error.

`OpenMeteoError.kind` to words:

| `kind` | With a cached forecast (status line) | No cache (body under `error.noCache.title`) | Notes |
|---|---|---|---|
| `rate_limited` | `error.openmeteo.rate_limited.status` | `error.openmeteo.rate_limited.body` | Don't retry before `retryAfterSec` when given; Refresh stays enabled. |
| `timeout` | `error.openmeteo.timeout.status` | `error.openmeteo.timeout.body` | Slow connection. |
| `network` | Online: `error.openmeteo.network.status`. Offline: S4 (`status.offline`). | Online: `error.openmeteo.network.body`. Offline: S5 (`error.offlineNoCache`). | Check `navigator.onLine` first. |
| `http` | `error.openmeteo.http.status` | `error.openmeteo.http.body` | 5xx and other statuses. |
| `bad_response` | `error.openmeteo.bad_response.status` | `error.openmeteo.bad_response.body` | Unreadable or wrong units. Nothing is shown from it. |
| `aborted` | none | none | We cancelled it (new beach chosen, page left). Silent: no message, no state change. |
- The score, caps and `reasons` are read from the data; the UI never makes up wording.
- Skeletons respect `prefers-reduced-motion` (no shimmer).

## 7. Marine data (S7) in detail

| `MarineSource.state` | Score | Note |
|---|---|---|
| `ok` | Uses waves and water | `marine.source` footnote |
| `far` (more than about 10 km) | Uses waves and water (Isobel's default `farMarine: "use"`) | Show the data **and** `advisory.marine_far.*` with the distance in miles and the "may differ from the beach" note |
| `missing` | Uses weather only | `advisory.marine_missing.*` ("Wave data unavailable"). Also shown if marine is on but no hour had data. |

The wave and water lines never appear when `marineUsed` is false. If the code later switches to `farMarine: "drop"`, the far note needs a new body ("not in the score"); ask Wren.

## 8. Install hint

Goal: one gentle, dismissible offer, never in the way.

| Platform | Condition | Card |
|---|---|---|
| **iPhone** in Safari, not already installed (`!navigator.standalone` and not `display-mode: standalone`) | Second visit or later, after a forecast has loaded | Title `install.ios.title` ("Add Beach Day to your Home Screen"), body `install.ios.body` ("Tap Share, then Add to Home Screen."), button `install.dismiss` ("Not now"). The Share glyph is decorative; the word "Share" carries the meaning. |
| **Android** and desktop Chromium | The browser fired `beforeinstallprompt` and the same visit rule holds | Title `install.android.title`, body `install.android.body`, buttons `install.action` ("Install app") and `install.dismiss`. The button calls `prompt()` once, then the card hides. `appinstalled` hides it too. |
| Installed (standalone) | any | Never shown |
| Other browsers | any | Never shown. The same steps are on `/how-it-works/` ("Add it to your phone"), so they are always findable. |

- It is an **inline card at the end of Today**, not a modal and not a sticky bar, so it never covers a focused element (WCAG 2.4.11).
- "Not now" is remembered in `localStorage` (key `beachday.installDismissed`, value = the time of the tap). **Android and desktop:** the card and its Install button stay hidden for **30 days** after "Not now" (Pip's rule), then may show once more. **iPhone:** it stays dismissed, because Safari has no install button to come back to; the steps remain on `/how-it-works/`. No countdown, no repeat inside the window.
- The visit counter is a number in `localStorage`; it is the only reason to wait for the second visit (HIG Onboarding: people want to use the app first).
- Never show the card on `/auth/*`, or while an Account sheet is open.

## 9. Update available

When the service worker finds a new version (Pip's `src/pwa/`), a toast appears above the tab bar:
`update.message` ("A new version of Beach Day is ready.") with buttons **Reload** (`update.reload`) and **Later** (`update.later`).
- `role="status"`. It does not take focus, and it never disappears by itself (WCAG 2.2.1): it waits for a tap.
- **Later** hides it until the next launch. No repeat inside a session.
- **Never show it, and never reload, while** the page is `/auth/callback` or `/auth/confirm` ("Finishing sign-in…" would spend the single-use code), while an Account form is busy, or on the Agents page while a reply is streaming, a job form is open or the Approve dialog is open.
- On the Agents page with text in the message box, the toast adds the line `update.draftWarning` ("Reloading clears the message you're typing."). Drafts live in memory only, so a reload loses them.
- Reload applies the new worker and reloads once.

## 10. Header, footer and the info pages

- **Header (forecast tabs):** beach name button (start), Refresh and Account buttons (end). Account is in the same place on Today, Days and Beaches (WCAG 3.2.6).
- **Footer on every page** (forecast, info pages, console, auth landing): `<nav aria-label>` `footer.nav.a11y` with three links, `footer.howItWorks` → `/how-it-works/`, `footer.resources` → `/resources/`, `footer.guide` → `/guide/`, then the credit `attribution` ("Weather data by Open-Meteo.com", a link to `attribution.url`), `attribution.license` (link `attribution.license.url`) and `attribution.note` ("Beach Day turns this data into a score."). Open-Meteo's data is CC BY 4.0, so the credit stays on every page and says we changed the data (doc 01 §2.4).
- **Info pages** (`/how-it-works/`, `/resources/`, `/guide/`): same header look as the app, a `nav.backToForecast` link at the top and bottom, one `<h1>`, a skip link `skip.toContent`. Full design: `info-pages.md`.
- **Skip link** `skip.toContent` is the first focusable item on every page.

## 11. `public/offline.html`

A static page with no scripts that need the network. Strings: `offline.title` ("You're offline"), `offline.body`, the button `action.tryAgain` (reloads the page) and `app.name`. These three strings are copied into the HTML at build time from `src/copy/en.json` (Pip or Penny decide how). A test checks that the file contains them.

## 12. Accessibility notes (WCAG 2.2 AA)

| Criterion | How |
|---|---|
| 1.3.1, 2.4.6 | One `<h1>` per view (the beach name, or the day name in a sheet). `<h2>` for "Why this score", "Hourly details". Landmarks: `<header>`, `<nav>` (tabs), `<main>`, `<footer>` |
| 1.4.1 | Score = word + number + colour. Warnings = icon + title + body |
| 1.4.3, 1.4.11 | Sable checks every colour pair, in light, dark and sunlight mode |
| 1.4.4, 1.4.10 | 200 % text and 320 px width with no loss and no sideways scroll; Spanish about 30 % longer fits |
| 2.4.3, 2.4.7, 2.4.11 | Focus order follows the picture; visible ring; the tab bar and the toast never cover the focused element |
| 2.5.7 | Previous day, Next day and Refresh buttons replace swipe and pull |
| 2.5.8 | Every control at least 44 × 44 px |
| 3.2.6 | Account, About the score and the footer links never move |
| 3.3.7 | The chosen beach is remembered |
| 4.1.3 | One polite status line; alerts only for S5, S6b, S6c; the toast is a status |
| VoiceOver | First after load: the beach name heading, then "Great, score 86 of 100" |

`lang="en"`. Sheets are `<dialog>` with `showModal()`, `aria-labelledby`, focus to the heading on open and back to the opener on close. Motion respects `prefers-reduced-motion`; blur respects `prefers-reduced-transparency`.

## 13. Acceptance criteria (for Tess)

- **AC-F1** Given no stored beach, when the app starts, then the picker is on Today, no alert or sheet opens, and nothing is requested from Open-Meteo.
- **AC-F2** Given a chosen beach, when the page is reloaded, then the same beach opens without asking.
- **AC-F3** Given cached data 4 h old and no network, when the app opens, then the cached verdict shows with "Offline · Updated 4 h ago" and "Old forecast", and no alert dialog appears.
- **AC-F4** Given no cache and no network, then `error.offlineNoCache` and **Try again** show, in a `role="alert"` region.
- **AC-F5** Given marine data null, then the score still shows with "Wave data unavailable for this beach today" and "The score uses weather only."
- **AC-F6** On every state, no visible or hidden text contains the word "safe" (case-insensitive), and the link "Official rip current forecast (National Weather Service)" and the line "Swim near a lifeguard and obey beach flags." are present whenever a forecast is shown.
- **AC-F7** Given `thunder` in the advisories, then the thunder warning is the first warning and tells the person to leave the beach when they hear thunder.
- **AC-F8** With VoiceOver, after load the first announcement is the beach name, then "Great, score 86 of 100".
- **AC-F9** At 200 % text and 320 px width nothing is cut off and nothing scrolls sideways.
- **AC-F10** Every tab, row, chip, Refresh, Close, Previous day and Next day target is at least 44 × 44 px.
- **AC-F11** On iPhone Safari, second visit, the install card shows once; "Not now" hides it (iPhone: for good; Android and desktop: for 30 days); in standalone mode it never shows.
- **AC-F12** Given a waiting service worker, the toast appears without taking focus, does not disappear by itself, and does not appear on `/auth/*` or with a streaming reply.
- **AC-F13** After 6 pm (or sunset), Today shows tomorrow with `day.afterHours`.
- **AC-F14** Every key used by the forecast UI exists in `src/copy/en.json`; the copy lint exits 0.
- **AC-F15** The footer on every page links to `/how-it-works/`, `/resources/` and `/guide/` and shows "Weather data by Open-Meteo.com".

## 13a. Build decisions, wave 3 (2026-12-16; they override sections 2, 3, 5 and 9 where they differ)

The lead's decisions, as Remy built them, reviewed against this doc:

| Section | Designed in wave 2 | Built and accepted |
|---|---|---|
| 2, 5 | Three tabs (Today, Days, Beaches), day detail sheet | **One scroll**: score card, reasons, "Next 5 days" strip of day chips, safety block, hourly details. Tapping a chip changes the card above it. No tab bar, no day detail sheet. Keys `tab.*`, `day.prev`, `day.next`, `day.seeToday`, `beach.change.a11y` and `beach.pick.selected.a11y` are unused for now. |
| 2, 3 | Beach picker sheet and inline picker | **A native `<select>`** (grouped by county) in a card at the top, always visible. First run shows it with a short invitation; the select takes focus. Native control, so the platform sheet comes free. |
| 5 | Previous and Next day buttons in a sheet | **Earlier days and Later days** buttons beside the strip heading (`days.earlier`, `days.later`) scroll the strip; each chip is also a button, so no swipe is required (2.5.7). |
| 9 | Toast above the tab bar | **In-flow banner** at the top of `<main>` inside a `role="status"` slot: Reload and Later, never focus-stealing, held on `/auth/*` by Pip's code. Still to design: hold it while an Account form is busy (the Account sheet is not in the hold list yet). |

Kept as designed: status line, stale chip, error and offline cards, About sheet, install card, safety block, footer.
Review notes for Remy (owner) are in the wave 3 report: hard-coded strings, the duplicate offline wording, and the picker card pushing the verdict down.

## 14. Open items

- **Isobel:** `ScoreResult.reasons` is structured, so wording lives here (agreed with Ellis's types). Confirmed from `score.ts`: `marine_far.value` is `distanceKm`, `marine_far` shows with the data, `marine_missing` also fires when marine is on but empty. Still to confirm: `TimeWindow.end` is the last hour (section 4.1 adds one hour). Note `FAR_MARINE_KM` is 10 in code while the far cell is often 16 to 21 km out; the copy shows the real distance.
- **Sable:** a visual spec for the reason icons, advisory blocks (warning and info style), skeletons and the install card.
- **Pip:** the update toast's trigger and the "not on `/auth/*`" rule; the `offline.html` text copy.
- **Remy:** the optional "Use my location" button; the storage key names; the plural helper (`.one` and `.other` keys, console deck).
- Spanish is not written yet. The keys, placeholders and budgets are ready for it (about 30 % longer).

## Sources

- Apple HIG: Layout <https://developer.apple.com/design/human-interface-guidelines/layout> · Loading <https://developer.apple.com/design/human-interface-guidelines/loading> · Alerts <https://developer.apple.com/design/human-interface-guidelines/alerts> · Sheets <https://developer.apple.com/design/human-interface-guidelines/sheets> · Tab bars <https://developer.apple.com/design/human-interface-guidelines/tab-bars> · Writing <https://developer.apple.com/design/human-interface-guidelines/writing> · Onboarding <https://developer.apple.com/design/human-interface-guidelines/onboarding> (read through `knowledge/ux-designer-apple-hig/docs/`)
- WCAG 2.2: Target size <https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum>, Focus not obscured <https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum>, Dragging <https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements>, Use of colour <https://www.w3.org/WAI/WCAG22/Understanding/use-of-color>, Status messages <https://www.w3.org/WAI/WCAG22/Understanding/status-messages>
- Project docs: `docs/01-use-case-and-beach-score.md` (score, caps, advisories, attribution), `docs/02-pwa-installability.md` (install, update), `docs/03-architecture.md` §8 (data flow), `docs/decisions.md` D-002, `src/types/forecast.ts`.
