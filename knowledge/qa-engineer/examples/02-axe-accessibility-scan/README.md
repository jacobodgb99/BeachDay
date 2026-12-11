# 02 · axe accessibility scan in every state, light and dark

**What good looks like:** axe runs through `@axe-core/playwright` with WCAG A/AA tags, including `wcag22aa`, on every state of the screen (loaded, error), in light and dark, with reduced motion. A known-bad page proves the scan really catches problems, so a green run means something.

Source: <https://playwright.dev/docs/accessibility-testing>. "automated testing cannot detect all types of WCAG violations", so manual VoiceOver and TalkBack passes are still required (`docs/05-testing-and-accessibility.md`).

## Files
- `tests/a11y.spec.ts`: extends example 01's fixture (mocked Open-Meteo and pinned clock) with a shared `makeAxeBuilder` (the guide's fixture pattern). It has 4 tests.
- `broken.html`: low-contrast text, an image without alt, an unlabeled input and an empty button.
- `playwright.config.ts`: reuses `../01-e2e-mocked-forecast/server.mjs` on port 4174.

## Run
From `knowledge/`:
```bash
npx playwright test -c qa-engineer/examples/02-axe-accessibility-scan/playwright.config.ts --trace off
```
Result when written (2026-12-11): **4 passed**. On `broken.html` axe reported `button-name, color-contrast, image-alt, label`.

## What it caught
The first run failed in **dark mode**: `color-contrast (serious): 2 node(s)`. The page set a dark background but left links in the browser's default blue. The fix (`a { color: #7cc0ff }` in the dark media query) is in example 01's `index.html`. Light mode alone would have passed, which is why every state is scanned in both schemes.
