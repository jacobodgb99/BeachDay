# Turning the HIG into CSS: backdrop-filter and user-preference media queries (MDN)

Sources:
- `backdrop-filter`: <https://developer.mozilla.org/en-US/docs/Web/CSS/backdrop-filter>. **Baseline 2024.**
- `prefers-reduced-transparency`: <https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-transparency>. **"Limited availability… Experimental"**: "This feature is not Baseline because it does not work in some of the most widely-used browsers."
- `prefers-contrast`: <https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-contrast>. **Baseline, widely available.** Values: `no-preference`, `more`, `less`, `custom`.
- `prefers-reduced-motion`: <https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion>. **Baseline, widely available.** "used to detect if a user has enabled a setting on their device to minimize the amount of non-essential motion."

## Recipe: a "regular" glass bar on the web
```css
.glass {
  background: var(--glass-fill);              /* translucent tint, never 0 */
  -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(180%);
  backdrop-filter: blur(var(--glass-blur)) saturate(180%);
  border: 1px solid var(--glass-stroke);
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .glass { background: var(--surface-opaque); }               /* no blur: go solid */
}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
  .glass { background: var(--surface-opaque); backdrop-filter: none; -webkit-backdrop-filter: none;
           border-color: var(--stroke-strong); }
}
```
- Text on glass must pass contrast against the **worst case** behind it. In practice, check label colors against both the glass fill composited over pure white and over pure black, or over the darkest and brightest content that can scroll underneath. Example 01 does this.
- `prefers-reduced-transparency` isn't supported everywhere, so `prefers-contrast: more` triggers the same solid fallback. Even with no media query match, the glass fill must be opaque enough to pass on its own.
- `backdrop-filter` creates a stacking context and costs GPU on mid-range phones. Keep it to a couple of fixed bars and never put it on scrolling list items (web-performance skill).
- Playwright can emulate `colorScheme`, `reducedMotion`, `forcedColors` and `contrast: 'more'`, but **not** reduced transparency (no option in 1.63). Test that path by forcing the class or by `page.emulateMedia({ contrast: 'more' })`, which shares the fallback.
