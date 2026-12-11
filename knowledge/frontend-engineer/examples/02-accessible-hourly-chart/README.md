# 02 · Accessible hourly score chart (SVG + data table)

**What good looks like:** the chart is **one** image to assistive technology (`<svg role="img" aria-labelledby>`). Its name is a computed short description: the highest and lowest hour, each with its verdict word. A captioned `<table>` right after the chart is the long description, visible to everyone. The y-axis starts at zero. The "Good" threshold line is labelled in text, and colour is never the only signal.

Sources:
- MDN `img` role, SVG section: "set `role="img"` on the outer `<svg>` element and give it a label". <https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Roles/img_role>
- W3C WAI complex images: "a two-part text alternative is required… The second part is the long description – a textual representation of the essential information conveyed by the image." <https://www.w3.org/WAI/tutorials/images/complex/>
- HIG Charts: zero baseline for bar charts; summaries over per-point labels. See `knowledge/ux-designer-apple-hig/docs/hig-interaction-gestures-buttons-charts.md`.
- Playwright `toHaveAccessibleName`, `ariaSnapshot()`: <https://playwright.dev/docs/aria-snapshots>

## Run
From `knowledge/`:
```bash
npx playwright test -c frontend-engineer/examples/02-accessible-hourly-chart/playwright.config.ts --trace off
```
Result when written (2026-12-11): **5 passed** (accessible name, table rows, exact ARIA snapshot, axe light and dark).

## Lessons from building it
- **`role="img"` didn't hide SVG `<text>` in Chromium's accessibility tree.** The "60" axis label showed up as a child of the image. Fix: `aria-hidden="true"` on text inside the SVG. Mutation check: removing it made the snapshot test fail.
- **`toMatchAriaSnapshot()` is lenient about extra children**, so it passed even with the leaked "60". To prove something is *absent*, compare the exact string from `locator.ariaSnapshot()`. Names that contain a colon come back YAML-quoted (`- 'img "…: …"'`).
- The first draft of the test expected "41 (Poor)". The shared label thresholds (Great ≥ 80, Good ≥ 60, Fair ≥ 40) make 41 "Fair", and the test was corrected, not the code. Take thresholds from `src/score`, never from memory.
