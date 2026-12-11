# 01 · Safe-render score card

**What good looks like:** UI built with a tiny `h(tag, attrs, ...children)` helper that only ever creates elements and **text nodes**. It refuses `on*` attributes and non-`https:` URLs. The card reads "verdict, score N of 100" to screen readers (the bare number is `aria-hidden`), formats times in `America/New_York`, and always carries the NWS link (D-002). A CI scanner fails any file that uses an HTML sink.

Sources:
- MDN `textContent` ("We advise against using innerHTML to get or set text… can be susceptible to XSS attacks"): <https://developer.mozilla.org/en-US/docs/Web/API/Node/textContent>
- MDN `innerHTML` ("probably the most common vector for cross-site scripting (XSS) attacks"): <https://developer.mozilla.org/en-US/docs/Web/API/Element/innerHTML>
- MDN `Intl.DateTimeFormat` (`timeZone`): <https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat>
- Playwright ARIA snapshots (`toMatchAriaSnapshot`): <https://playwright.dev/docs/aria-snapshots>

## Files
- `score-card.js`: `h()` and `renderScoreCard(data)`.
- `check-no-html-sinks.mjs`: flags `innerHTML=`, `outerHTML=`, `insertAdjacentHTML(`, `document.write(`, `setHTMLUnsafe(` and `createContextualFragment(`.
- `page.html` plus `tests/score-card.spec.ts`: 4 tests (hostile strings, URL and handler refusal, ARIA snapshot plus axe, scanner).

## Run
From `knowledge/`:
```bash
npx playwright test -c frontend-engineer/examples/01-safe-score-card/playwright.config.ts --trace off
```
```bash
node frontend-engineer/examples/01-safe-score-card/check-no-html-sinks.mjs frontend-engineer/examples/01-safe-score-card/score-card.js
```
Result when written (2026-12-11): **4 passed**. The `<img onerror>` and `<script>` payloads rendered as literal text, and `window.__pwned` stayed undefined.

**Mutation check:** changing `h()` to insert strings with `insertAdjacentHTML` made both "hostile strings render as text" and the scanner test fail. Restoring the file made all 4 pass again.
