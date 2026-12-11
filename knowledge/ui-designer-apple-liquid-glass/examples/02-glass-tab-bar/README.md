# 02 · Glass tab bar with fallbacks, checked in a browser

**What good looks like:** Liquid Glass is approximated **once**, on the floating tab bar (the controls layer), using the regular variant (blur plus an 84 % tint). The score card underneath stays an opaque "standard material". Under increased contrast (and reduced transparency where supported) the glass turns solid. Under Reduce Motion the bar's transition drops to near zero. Tabs are at least 44×44 and the bar clears the home indicator with `env(safe-area-inset-bottom)`.

Sources:
- HIG Materials: "Don't use Liquid Glass in the content layer." "Use Liquid Glass effects sparingly." The regular variant is for "when background content might create legibility issues". <https://developer.apple.com/design/human-interface-guidelines/materials>
- HIG Accessibility: iOS default control size 44×44 pt, minimum 28×28 pt. "reducing automatic and repetitive animations". <https://developer.apple.com/design/human-interface-guidelines/accessibility>
- MDN `backdrop-filter` (Baseline 2024), `prefers-contrast`, `prefers-reduced-transparency` (limited availability), `prefers-reduced-motion`: see `../../docs/web-translation-backdrop-filter-and-media-queries.md`.
- Playwright `emulateMedia`: <https://playwright.dev/docs/emulation>

## Files
- `page.html` + `component.css`: uses the tokens from `../01-tokens-contrast-check/tokens.css`.
- `tests/glass.spec.ts`: 7 tests (computed styles per mode, target sizes and axe in light and dark).

## Run
From `knowledge/`:
```bash
npx playwright test -c ui-designer-apple-liquid-glass/examples/02-glass-tab-bar/playwright.config.ts --trace off
```
Result when written (2026-12-11, Chromium, Pixel 7 emulation): **7 passed**. A screenshot review in light and dark showed the bar floating above the content with the card opaque beneath it.

## Limits of this check
- Playwright 1.63 can't emulate `prefers-reduced-transparency`. The test covers the shared fallback through `contrast: 'more'`. Check Reduce Transparency by hand on an iPhone (Settings › Accessibility › Display & Text Size).
- A CSS blur isn't Apple's Liquid Glass (no refraction or specular highlights). That's fine: the goal is the hierarchy and legibility, not a pixel copy of the system material.
- WebKit (iOS Safari) needs `-webkit-backdrop-filter`. Both are declared. Verify on a real iPhone, since only Chromium ran here.
