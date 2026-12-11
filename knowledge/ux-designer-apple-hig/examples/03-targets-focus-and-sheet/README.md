# 03 · Tap targets, focus not obscured, and a sheet that needs no dragging

**What good looks like:** the interaction rules from the spec are checked in a real browser, and each check is shown to fail when the rule is broken.

| Rule | Source | Test |
|---|---|---|
| Every target is at least 44×44 CSS px | HIG Accessibility (iOS default 44×44 pt); WCAG 2.5.8 (24 px minimum) | measures every visible `a`/`button` |
| Focus never fully hidden behind the fixed tab bar | WCAG 2.4.11 <https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum> | tabs through the page; a `?nopad` variant proves it bites |
| Day changes without swiping | WCAG 2.5.7 <https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements>; HIG Gestures ("Give people more than one way to interact") | Previous/Next buttons, tapped |
| Sheet resizes without dragging, closes with Esc, returns focus | HIG Sheets (grabber "also works with VoiceOver"; Close button) | `<dialog>` + grabber `<button aria-expanded>` |

## Run
From `knowledge/`:
```bash
npx playwright test -c ux-designer-apple-hig/examples/03-targets-focus-and-sheet/playwright.config.ts --trace off
```
Result when written (2026-12-11, Chromium, Pixel 7 with touch): **5 passed**. With `scroll-padding-bottom` removed, the "5 PM" row ended up entirely behind the tab bar when focused, so the 2.4.11 check does catch the bug.

## The fix in one line
```css
html { scroll-padding-bottom: calc(var(--bar-h) + 24px); }
```
