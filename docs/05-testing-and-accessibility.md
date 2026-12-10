# 05 — Testing and accessibility

> Audience: the QA agent, the accessibility agent and every builder agent (each PR ships with tests).
> Researched 2026-12-10 from W3C WAI (WCAG 2.2), MDN, Chrome/Lighthouse release notes and the Netlify, Open-Meteo and Claude docs referenced in the other files.

## 1. Test strategy (pyramid)

| Layer | Tool | What | Runs |
|---|---|---|---|
| Unit | **Vitest** | `score.ts` (sub-scores, caps, windows, renormalisation when marine data is missing), Open-Meteo URL builders and response normalisers, WMO code mapping, allow-list/deny-list, path normalisation, secret scanner, session HMAC, agent frontmatter parser, model alias map | every commit |
| Contract | Vitest + **recorded fixtures** | real Open-Meteo JSON (forecast + marine, single and multi-location, with `null`s) saved under `tests/fixtures/`; one optional live "canary" test (flagged, not in CI by default) that checks variable names still exist | every commit; canary nightly |
| Function | Vitest against handlers with **mocked** Anthropic, GitHub and Blobs | auth (401 without cookie, CSRF Origin check), rate-limit paths, chat SSE framing, job state machine (idempotent on retry), approve flow (re-validation, stale detection, fast-forward-only ref update, single commit for multi-file) | every commit |
| Local integration | `netlify dev` (Netlify CLI) | Functions + redirects + headers + Blobs locally | before PR |
| End-to-end | **Playwright** (Chromium, WebKit, mobile emulation: iPhone, Pixel) | pick beach → today card → 5-day strip; offline reload shows the cached forecast; install manifest present; console login → chat stream (mocked Claude) → proposal → approve (mocked GitHub) | every PR (against a Deploy Preview URL) |
| Accessibility | **@axe-core/playwright** in the e2e run, plus manual checks (§3) | zero serious/critical axe violations on every page/state | every PR |
| Performance/PWA | Lighthouse (performance, a11y, best practices), Chrome DevTools → Application (Manifest, Service Workers) | Lighthouse **removed its PWA category in v12** (2024) after Chrome's installability criteria changed, so check installability manually or with targeted checks | per release |
| Real devices | iPhone (Safari, Add to Home Screen, standalone, offline), Android (Chrome install prompt, WebAPK) | install, launch, offline, update prompt | per release |

Playwright notes: run with `--trace off` by default (turn on traces only to debug). Use `page.route('https://api.open-meteo.com/**', …)` to serve fixtures, making e2e deterministic. Emulate offline with `context.setOffline(true)`. Never call the real Claude or GitHub APIs from CI; only the deployed app does that with real secrets.

### 1.1 Scoring test cases (must exist)

- A perfect day (78–86 °F, 10 % rain, 5 mph, 1 ft waves, 82 °F water) → **Great** (≥ 80).
- A thunderstorm code in the 2 pm hour → that hour ≤ 15; best window moves to the morning; advisory present.
- Gusts of 40 mph → capped ≤ 30.
- Marine `null` → waves/water dropped, weights renormalised, "marine data unavailable" flag.
- Marine cell more than 10 km from the beach → distance note flag.
- Feels-like 105 °F → heat advisory, air sub-score 0.
- UV 11 → advisory only, score unchanged.
- Day boundaries in `America/New_York`, including a fixture around the DST change (the API fixes `utc_offset_seconds` for the whole response).
- Snapshot of the `reasons[]` strings (they're user-facing copy).

### 1.2 Security tests (must exist before the commit path is enabled)

- Every `/api/*` route without a session → 401; with a wrong `Origin` → 403.
- Proposals that touch `netlify/functions/x.mts`, `../etc`, `.github/workflows/a.yml`, `package.json`, `public/sw.js` → rejected at proposal time **and** at approve time (also when the stored proposal is tampered with directly in Blobs).
- Content containing `sk-ant-…`, `github_pat_…` or `process.env` inside `src/**` → rejected.
- Approve twice concurrently → exactly one commit.
- Background job retried by Netlify → does not run twice (conditional write).
- Build output scan: no `ANTHROPIC`/`GITHUB_TOKEN` strings in `dist/` (our own scan; Netlify secret scanning is not on the Free plan, D-004).

## 2. Accessibility target: WCAG 2.2 AA

WCAG 2.2 is the current W3C recommendation; new criteria compared with 2.1 that affect us:

| SC | Level | What it means for Beach Day |
|---|---|---|
| **2.4.11 Focus Not Obscured (Minimum)** | AA | The sticky header/bottom nav and the iOS install hint must not cover the focused element |
| **2.5.7 Dragging Movements** | AA | The swipeable 5-day strip and hourly chart need tap/button alternatives (prev/next buttons) |
| **2.5.8 Target Size (Minimum)** | AA | Targets ≥ **24 × 24 CSS px** (or spaced); we use **≥ 44 × 44** for the main controls, which is comfortable on phones |
| **3.2.6 Consistent Help** | A | Help/"About the score" link in the same place on every page |
| **3.3.7 Redundant Entry** | A | Remember the selected beach; don't make users re-pick |
| **3.3.8 Accessible Authentication (Minimum)** | AA | Console login: allow paste and password managers; no cognitive puzzles |

Plus the classics that bite weather apps:

- **Colour is never the only signal (1.4.1):** the score uses colour **plus** the text label (Great/Good/Fair/Poor) and the number; advisories use an icon **plus** text.
- **Contrast (1.4.3 / 1.4.11):** text ≥ 4.5:1 (≥ 3:1 for large text), and chart lines/score-ring/focus indicators ≥ 3:1 against adjacent colours. Check the "sandy" palette in both light and dark mode, and in **bright sunlight** (on the beach!): prefer a high-contrast palette.
- **Charts (1.1.1):** every chart (hourly score, wind, waves) has a **text/table alternative** ("Best 9 am–1 pm; rain 60 % after 3 pm") and is not a canvas-only image. SVG with `role="img"` + `aria-label`, or a visually hidden data table.
- **Units read correctly:** "82°F" is read inconsistently by screen readers; use `<abbr title="degrees Fahrenheit">°F</abbr>` or visually hidden text, and spell out "miles per hour" in labels.
- **Reflow and zoom (1.4.10 / 1.4.4):** works at 320 CSS px width and 200 % text; **don't disable pinch-zoom** in the viewport meta.
- **Motion:** respect `prefers-reduced-motion` (no animated waves for those users).
- **Language:** `<html lang="en">`, and `lang="es"` on any Spanish copy (a large share of South Florida speaks Spanish; i18n is a good v2 candidate).
- **Status messages (4.1.3):** "Updated 7:42 am", "You're offline: showing the last forecast" and errors go in an `aria-live="polite"` region; chat streaming output in a live region that announces **complete sentences or the finished message**, not every token (use `aria-busy="true"` while streaming).
- **Forms:** the beach picker is a native `<select>` or an accessible combobox with a `<label>`; the console chat input has a visible label; the "Approve & deploy" button is a real `<button>` behind a confirmation dialog (focus-trapped `<dialog>`, Esc closes, focus returns).
- **Diff view:** use semantic markup (`<ins>`/`<del>` or a table with headers) and don't rely on red/green alone (prefix lines with +/−).
- **Standalone PWA:** there's no browser back button, so provide in-app navigation and handle the Android back gesture via history state.

### 2.1 Manual accessibility checks per release

1. Keyboard only: tab through everything; visible focus; no traps; the dialog returns focus.
2. **VoiceOver on iPhone** (Safari and installed standalone app) and **TalkBack on Android Chrome**: pick a beach, hear the verdict and reasons, open the hourly details, use the chat.
3. 200 % text and a 320 px viewport.
4. High contrast / forced colours (Windows) for the console on desktop.
5. Reduced motion on.

## 3. Definition of done (every PR from an agent)

- [ ] Unit tests for new logic; e2e updated if UI flows change; axe has no serious/critical issues.
- [ ] No new secrets or env reads in `src/**`; allow-list respected.
- [ ] Copy for any new score reason/advisory reviewed (plain language, no "safe to swim").
- [ ] Works offline (or degrades with a clear message).
- [ ] Deploy Preview checked on a phone-sized viewport.

## Sources

- W3C WAI, What's new in WCAG 2.2: <https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/> · WCAG 2.2: <https://www.w3.org/TR/WCAG22/>
- Lighthouse releases (PWA category removed in v12): <https://github.com/GoogleChrome/lighthouse/releases> · Chrome, Revisiting installability criteria: <https://developer.chrome.com/blog/update-install-criteria>
- MDN, PWA best practices: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Best_practices>
- MDN, ARIA live regions: <https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Guides/Live_regions>
- Playwright: <https://playwright.dev/docs/intro> · axe-core for Playwright: <https://github.com/dequelabs/axe-core-npm/tree/develop/packages/playwright> · Vitest: <https://vitest.dev/>
- Netlify CLI local development: <https://docs.netlify.com/api-and-cli-guides/cli-guides/local-development/>
- Open-Meteo docs (fixtures and variable names): <https://open-meteo.com/en/docs>, <https://open-meteo.com/en/docs/marine-weather-api>
