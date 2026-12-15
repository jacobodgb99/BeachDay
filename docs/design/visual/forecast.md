# Forecast screen (`/`)

Owner: Sable. Build: Remy (`index.html`, `src/ui/**`). Flows, states and copy: Wren (`docs/design/ux/`; sample strings below are placeholders, **Wren's deck wins**). Data shapes: `src/types/forecast.ts`. Safety rules: D-002 (never "safe to swim"; the NWS link and the flags line are always there). Shell: `shell.md`. Classes: `README.md` index; code: `src/ui/tokens.css`.

## 1. Order on the page (answer first, then reasons, then details)

Inside `main.container.stack` (16 px gap, 24 px between sections):

1. Status banners when they apply: offline, stale marine data, install hint (§9, §10).
2. **Beach picker** (§3).
3. **Today / selected day score card** (§4), then **advisories** (§6), then **reasons** (§5).
4. **Day strip** (§7) with previous and next buttons.
5. **Details card**: safety line, NWS link, "About the score" link, marine note, Open-Meteo attribution (§8).
6. Footer (`shell.md`).

The score card shows the **selected** day. Selecting another day chip updates the card and its heading ("Saturday" instead of "Today"); focus stays on the chip, and a polite live region says the new answer ("Saturday: Great, best 9 am to 1 pm").

## 2. Mobile layout (360 to 430 px, the target)

```
 [safe area]
 ┌ glass header: logo Beach Day ............ (Account) ┐
 │ Beach            [ Fort Lauderdale Beach        v ] │  card, select 44 px
 │ ┌ score card ──────────────────────────────────┐   │
 │ │  ( ring 72 )   Good                           │   │
 │ │  8 rem         Best 9 am to 1 pm              │   │
 │ │                Updated 7:42 am                │   │
 │ └───────────────────────────────────────────────┘   │
 │ ▌ [bolt] Thunderstorms … (banner, only if any)     │
 │ Why                                                 │
 │   [rain] Rain likely after 3 pm (60 %) …            │
 │ Next days            ( < ) ( > )                    │
 │ [Sat 86 ▬▬▬ Great][Sun 64 ▬▬ Good][Mon …]  → scroll │
 │ ┌ details ─────────────────────────────────────┐   │
 │ │ Swim near a lifeguard and obey beach flags.   │   │
 │ │ [ Official rip current forecast (NWS)  ↗ ]    │   │
 │ │ Weather data by Open-Meteo.com · CC BY 4.0    │   │
 │ └───────────────────────────────────────────────┘   │
 footer: How it works · Resources · Guide · Agents  [Sunlight mode]
```

Everything is one column; no bottom tab bar (the shell has the only glass bar). Thumb zone: the select and the day strip are mid-screen; Account is top trailing (consistent help, 3.2.6).

## 3. Beach picker

Native `<select>` (HIG: "use native controls"), so iOS shows its wheel and Android its dialog for free.

```html
<div class="card picker">
  <label class="picker__label" for="beach">Beach</label>
  <select id="beach" class="select"> <optgroup label="Miami-Dade"> <option value="south-beach">South Beach</option> … </optgroup> … </select>
</div>
```

| Part | Spec |
|---|---|
| `.card.picker` | solid card, 16 px padding, 4 px between label and select |
| `.picker__label` | 16 px semibold, `--color-text`, always visible (never a placeholder) |
| `.select` | min-height 44 px, 17 px text (no iOS focus zoom), `--radius-md`, 1 px (2 px in HC and sun) `--color-border-control` (4.51:1 on the card), native arrow |
| Groups | `optgroup` per county (Miami-Dade, Broward, Palm Beach, Monroe, Collier) |

States: default · hover (≥ hover devices: border stays, no change; native control) · focus (3 px ring) · open (native) · disabled while the first load runs (native `disabled`; unlike the buttons there is no focus to lose on a control nobody is using yet) · loading (select disabled, label unchanged) · error (the select stays usable; the error is the banner in §10) · **empty**: nothing chosen yet shows the first option "Choose a beach" selected and the **empty state** (§10) under it. The choice is remembered (3.3.7).

## 4. Score card (`.card.score-card`, content layer, solid)

```html
<section class="card score-card score--good" aria-labelledby="score-title">
  <div class="score-ring">
    <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <circle class="score-ring__track" cx="60" cy="60" r="52"/>
      <circle class="score-ring__arc" cx="60" cy="60" r="52" pathLength="100" stroke-dasharray="72 100" transform="rotate(-90 60 60)"/>
    </svg>
    <div class="score-ring__center"><span class="score-ring__value">72</span><span class="score-ring__unit">out of 100</span></div>
  </div>
  <div>
    <h2 id="score-title" class="score-card__label">Good</h2>
    <p class="score-card__window">Best 9 am to 1 pm</p>
    <p class="score-card__meta">Today, Fri Dec 19 · Updated 7:42 am</p>
  </div>
</section>
```

| Part | Spec | Colour |
|---|---|---|
| Card | `--radius-card` 20 px, 16 px padding, `--elev-1`, 1 px `--color-divider` | `--color-surface` |
| `.score-ring` | 8 rem square (128 px at default text size); SVG viewBox 120, circle r 52, stroke 10 (14 in HC and sun); arc from 12 o'clock, round caps; `pathLength="100"` so the dash is the score; set `stroke-dasharray` as an **SVG attribute** (no inline style, CSP) | track `--color-track`, arc `--score` |
| `.score-ring__value` | 48 px bold, tabular numerals | `--color-text` (not the score colour) |
| `.score-ring__unit` | 13 px | `--color-text-secondary` |
| `.score-card__label` | the word Great, Good, Fair or Poor, 28 px bold, an `h2` | `--color-text` |
| `.score-card__window` | 17 px semibold, "Best 9 am to 1 pm" | `--color-text` |
| `.score-card__meta` | 15 px, date and "Updated …" | `--color-text-secondary` |
| Score hook | `.score--great` etc. on the card sets `--score` for the ring | `--score-*` (3:1 or better on the card, `contrast.md`) |

Score is carried by **number, word and arc length**; colour is the fourth cue. The ring SVG is `aria-hidden`; the number and unit are real text so a screen reader reads "72 out of 100", "Good", "Best 9 am to 1 pm". Never write "safe" here or anywhere.

States (build all):

| State | Look |
|---|---|
| Great, Good, Fair, Poor | as above; hook class changes |
| Loading | same card: ring replaced by a 128 px circle `.skeleton` (radius 50 %), three `.skeleton` lines (60 %, 40 %, 50 % wide, 20 px tall) in the text column; `role="status"` text "Loading forecast" (sr-only); no spinner |
| No score (`result: null`) | ring track only (no arc), value shows an em dash `—`, label "No score for this day", meta says why in one line (Wren) |
| Marine data missing or far | card unchanged; the banner in §6 explains; ring unaffected |
| Stale / offline | card unchanged; meta reads "Showing forecast from 7:42 am" and the offline banner (§10) is above the picker |
| Error | the card is replaced by the error panel (§10) |
| Pressed / hover / focus | none: the card is not a control |
| Reduced motion | the arc just appears at its length (no sweep); with motion it grows over 300 ms when the value changes (only if set via CSSOM `style.strokeDasharray`; an attribute change jumps, which is fine) |

Narrow (< 360 px): ring above text, left aligned.

## 5. Reasons (`ul.reasons`)

Two or three lines, most important first, from `ScoreResult.reasons`. Each: a 24 px icon (decorative) and one line of text (Wren's copy: "Light wind (6 mph)", "Rain likely after 3 pm (60 %)", "Water 81 °F").

| Factor | Icon |
|---|---|
| rain | `i-rain` | 
| sky | `i-cloud-sun` |
| air | `i-thermometer` |
| wind | `i-wind` |
| waves | `i-wave` |
| water | `i-drop` |

Text 17 px `--color-text`; icons `--color-text-secondary`. A short `h3` "Why" (17 px semibold) heads the list. Good and bad reasons look the same (the words say which); no green ticks or red crosses.

## 6. Advisories (`.banner`)

One banner per `Advisory.kind`, danger first, then warn, then info, in a `ul` with 8 px gaps. Anatomy: 24 px icon (coloured with the edge), bold title, one sentence, optional link. 4 px start edge (6 px in HC and sun), 1 px divider, `--radius-md`, solid tinted background. Text is always `--color-text`; the colour only supports.

| Kind | Variant | Icon | Notes |
|---|---|---|---|
| `thunder` | `.banner--danger` | `i-bolt` | Fixed safety text: "Lightning risk: leave the beach when you hear thunder." |
| `heat` | `.banner--danger` | `i-thermometer` | |
| `surf` | `.banner--danger` | `i-wave` | high surf; do not say "dangerous" as a verdict on the whole beach |
| `uv` | `.banner--warn` | `i-sun` | band and "SPF 30+, shade 10 am to 4 pm" tips |
| `fog` | `.banner--warn` | `i-cloud` | |
| `marine_far` | `.banner--info` | `i-info` | "Wave and water estimates from Open-Meteo" plus "from about X km away" |
| `marine_missing` | `.banner--info` | `i-info` | "Wave and water data unavailable; score uses weather only" |

States: static (no hover, no focus; not a control). A banner with an action (Retry, Dismiss) holds `.btn` or `.btn--quiet` children in `.banner__actions`, 44 px tall. Advisories do **not** auto-dismiss and are not animated in (a danger banner that appears must not shift the layout under the user's finger: reserve nothing, but insert above the reasons only before first paint or on day change).

## 7. Day strip

```html
<section aria-labelledby="days-title">
  <div class="cluster cluster--between"><h2 id="days-title" class="text-title-2 mb-0">Next days</h2>
    <div class="cluster"><button class="btn btn--icon" type="button" aria-label="Earlier days"><svg class="icon" aria-hidden="true"><use href="/assets/icons.svg#i-chevron-left"/></svg></button> <button …"Later days" i-chevron-right…/></div></div>
  <div class="day-strip-wrap"><ul class="day-strip"> <li><button class="day-chip score--great" type="button" aria-pressed="true"> … </button></li> … </ul></div>
</section>
```

`.day-chip` (a `<button>`, so Enter and Space work):

```html
<button class="day-chip score--great" type="button" aria-pressed="true">
  <span class="day-chip__dow">Sat</span><span class="day-chip__date">Dec 20</span>
  <svg class="icon" aria-hidden="true"><use href="/assets/icons.svg#i-sun"/></svg>
  <span class="day-chip__score">86</span>
  <svg class="day-chip__bar" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
    <rect class="day-chip__bar-track" width="100" height="8" rx="4"/><rect class="day-chip__bar-fill" width="86" height="8" rx="4"/></svg>
  <span class="day-chip__label">Great</span>
</button>
```

| Part | Spec |
|---|---|
| Strip | CSS grid, one column per day, `minmax(92px, 1fr)`, 8 px gap, scrolls sideways with scroll snap, `overscroll-behavior-x: contain`. The two **buttons** (`Earlier days`, `Later days`, 44 × 44, `.btn--icon`) call `scrollBy` one chip width: this is the alternative to swiping (WCAG 2.5.7). At the ends the button is `aria-disabled="true"` (text secondary on sunken, 6.87:1) and stays focusable |
| Chip size | min height 132 px, full cell width (≥ 92 px), 12 px padding, `--radius-md`, so the target is far above 44 px |
| Contents (top to bottom) | weekday 15 px bold · date 13 px secondary · weather icon 24 px (daily `code`: `i-sun`, `i-cloud-sun`, `i-cloud`, `i-rain`, `i-storm`) · score 22 px bold · bar (8 px tall, track `--color-track`, fill `--score`) · label 13 px semibold |
| Today | weekday shows "Today" (Wren) |
| No score | score `—`, empty bar track, label "No score" |

Chip states: default (1 px divider border, card fill) · hover (≥ hover devices: `--color-surface-sunken`) · focus (3 px ring) · **selected** (`aria-pressed="true"`: 3 px accent border, accent-tint fill; the thicker border is a shape cue, not only colour) · pressed (no scale; the fill change is instant) · disabled (never) · loading (a `.skeleton` block of chip size, 5 of them). Day chips are ordered today first, left to right, and the selected chip scrolls into view on selection (`scrollIntoView({ inline: "nearest" })`, `behavior: "auto"` under reduced motion).

Text on the selected chip sits on the accent tint over the card (secondary text 6.60 light, 6.04 dark, 10.47 HC light, 11.27 HC dark).

## 8. Details card (`.card.stack.stack--tight`)

In this order:

1. Safety line, 15 px `--color-text`: "Swim near a lifeguard and obey beach flags." (fixed copy). Preceded by `i-info` in a `.cluster`.
2. **NWS link**, `a.btn.btn--block.link-external` (the plain `.btn` is the outlined secondary style; there is no `.btn--secondary`), label "Official rip current forecast (National Weather Service)" (exact, D-002), trailing `i-external` icon, `rel="noopener noreferrer"`, opens the beach's `nwsSurfZoneUrl`. The label may wrap to two or three lines; the button grows (min-height, not height). If it opens a new tab, append `<span class="sr-only"> (opens in a new tab)</span>`.
3. "About the score" link, `.link-action` (44 px), same position on every screen (3.2.6).
4. Marine note when `marine.state` is `far` or `missing` (text version of the §6 banner is enough; do not repeat both).
5. **Attribution**, `p.attribution` (13 px secondary): "Weather data by Open-Meteo.com" (link), "CC BY 4.0" (link to <https://open-meteo.com/en/licence>) and "score calculated by Beach Day". The links keep their underline. Wording by Wren from `docs/01` §2.4.

## 9. Install hint (iPhone Safari, once, dismissible)

`.banner.banner--info`, `i-info` icon, one line, a `.btn.btn--quiet.btn--icon` (`i-close`, `aria-label="Dismiss"`) at the end, and the Share steps in words. It is in the normal flow at the top of the stack (not fixed, so it can never cover a focused element). Android shows our own Install button instead: `.btn.btn--primary` inside the same banner. Shown only in a non-standalone browser, never at launch of an installed app.

## 10. Banner states (offline, stale, error, empty, loading)

| State | Component | Spec |
|---|---|---|
| Offline with cached forecast | `.banner--info`, `i-wifi-off`, `role="status"` | One line: "Showing forecast from 7:42 am" (Wren). No Retry. The score card stays |
| Offline, nothing cached | `public/offline.html` (Pip's page) | Same visual language, palette per `README.md` |
| Stale marine data | `.banner--warn`, `i-alert` | marine fetched earlier than the forecast |
| Error (fetch failed) | `.card` with `.banner--danger` inside, `i-alert-octagon`, plain words, `.btn.btn--primary` "Try again" | `role="alert"` once; the picker still works |
| Empty (no beach chosen) | `.card` with `i-wave` icon 32 px, heading 22 px, one line, the picker focused | no score card, no strip |
| Loading (first paint) | picker real, score card skeleton, 5 skeleton chips, no spinner | polite status "Loading forecast" |
| Refresh | `.btn.btn--quiet` with `i-refresh` in the score card meta row ("Refresh", 44 px), `aria-busy="true"` while loading (stays enabled-looking, text "Refreshing…") | Pull-to-refresh is optional |

All banners: text `--color-text`, never colour alone, 44 px buttons.

## 11. Hourly chart (not in this wave; rules for when it is built)

SVG, not canvas. Bars or a line on the card surface, 2 px minimum strokes (3 px in sun), mark contrast 3:1 or better against the card (score colours already are), best window as a band: `--color-accent-tint` fill, 2 px `--color-accent` edge lines, and a text label above ("Best 9 am to 1 pm"). A visually hidden data table and a one-line text summary go with it (`data-visualization` skill). Hour labels "9 am" 13 px secondary; never rotate them. Horizontal scroll needs buttons (2.5.7).

## 12. Acceptance (for Tess)

- All 4 score labels render with word, number and arc; changing `forced-colors` or greyscale leaves them readable.
- The NWS link text equals "Official rip current forecast (National Weather Service)"; the flags line is present; the strings "safe to swim" and "safe" as a verdict appear nowhere.
- Day strip has working Earlier and Later buttons; selected chip has `aria-pressed="true"` and a thicker border.
- 200 % text zoom at 320 px: no overlap, no sideways scroll except the strip.
- axe clean in light, dark, HC and sunlight; contrast per `contrast.md`.
