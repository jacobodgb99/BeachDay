# 01 · Design tokens with a runnable contrast check

**What good looks like:** one `tokens.css` holding every color, type, shape and motion value as CSS custom properties, with dark, increased-contrast and reduced-motion overrides. Every text/background pair the design uses is listed in `pairs.json` and **checked by a script** in all four appearance modes. Translucent glass fills are composited over worst-case backdrops (white, black and the brand blue) before measuring, because the content scrolling underneath can be any of them.

Sources:
- HIG Accessibility contrast table (4.5:1 up to 17 pt; 3:1 at 18 pt or bold): <https://developer.apple.com/design/human-interface-guidelines/accessibility>
- HIG Dark Mode ("no lower than 4.5:1"; test with Increase Contrast): <https://developer.apple.com/design/human-interface-guidelines/dark-mode>
- HIG Materials (glass for controls only; legibility): <https://developer.apple.com/design/human-interface-guidelines/materials>
- WCAG 2.2 relative luminance and contrast ratio: <https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum>. Non-text 3:1: <https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast>

## Files
- `tokens.css`: the tokens (light default, `prefers-color-scheme: dark`, `prefers-contrast: more`, `prefers-reduced-motion: reduce`).
- `pairs.json`: the pairs that must pass and their minimums.
- `check-contrast.mjs`: no dependencies. It parses the token file, resolves `var()`, composites translucent backgrounds, computes WCAG ratios and exits 1 on any failure. It self-tests the math first (black/white = 21, `#777`/white = 4.48).
- `tokens.first-draft-failing.css`: the first draft, kept to prove the check bites.

## Run
```bash
node check-contrast.mjs
```
```bash
node check-contrast.mjs tokens.first-draft-failing.css
```
Set `VERBOSE=1` to print every ratio.

Results when written (2026-12-11):
- `tokens.css`: `56 checks, 0 failures`, exit 0.
- First draft: exit 1 with 4 failures:
  - dark `--text-on-accent` on `--accent` was 3.56. Fixed by darkening the dark-mode accent to `#1f6fc4` (5.09).
  - `--text-secondary` on 72 % glass fell to 3.96 over black (light) and 3.07 over white (dark). Fixed by raising glass opacity to 84 %, giving at worst 5.44 and 4.67.

## Lessons
- Glass that looks fine over the hero image can fail over the next thing that scrolls under it. Always check translucent fills over light *and* dark backdrops.
- Under `prefers-contrast: more`, glass becomes the opaque surface (`--glass-fill: var(--surface-opaque)`), matching the HIG's note that glass changes when people "increase contrast".
- The score colors only need 3:1 because the score number is large and bold. The label word next to it ("Great", "Fair") uses `--text-primary`, so colour is never the only signal (WCAG 1.4.1).
