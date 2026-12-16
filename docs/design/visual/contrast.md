# Contrast ratios (every text and UI colour pair)

Owner: Sable. Tokens: `src/ui/tokens.css`. Rule: text 4.5:1 (WCAG 1.4.3; HIG "up to 17 pt: 4.5:1"), UI parts, focus rings, chart marks and borders 3:1 (WCAG 1.4.11), in all four appearance modes.

**How these numbers were made.** I had no shell in this session, so the ratios below were **computed by hand** with the WCAG 2.2 formula (relative luminance `L = 0.2126 R + 0.7152 G + 0.0722 B` with the sRGB transfer function, ratio `(L1 + 0.05) / (L2 + 0.05)`; <https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum>), to two decimals. The light and dark core palette (page, card, text, link, scores) reuses values that `knowledge/ui-designer-apple-liquid-glass/examples/01-tokens-contrast-check` ran green on 2026-12-11; everything else is new. **Run the checker before anyone relies on this file:**

```bash
node docs/design/visual/contrast/check-contrast.mjs            # reads src/ui/tokens.css and contrast/pairs.json; exit 1 on any failure
VERBOSE=1 node docs/design/visual/contrast/check-contrast.mjs  # prints every ratio
```

It checks 7 modes: light, dark, light+more, dark+more, and sunlight on top of each OS setting (sun/light, sun/dark, sun/dark+more; the last two prove no dark value leaks through the sun block). If a number below disagrees with the script, the script wins and this file is fixed.

## The four appearance modes

| Mode | Trigger | Palette |
|---|---|---|
| **Light** | default | cool white, sea blue |
| **Dark** | `prefers-color-scheme: dark` | blue-black surfaces, light-tinted accents |
| **High contrast** | `prefers-contrast: more` (light or dark) | pure white or black page, black or white text, 2 px strokes, no shadows, opaque glass |
| **Sunlight** | `html[data-appearance="sun"]` (the user's switch) | always light, same values as high contrast light: text 12:1 to 21:1, 2 px strokes, 4 px focus ring, 500 weight body, opaque glass. Sunlight ratios equal the "High contrast light" column |

Reduced transparency: glass becomes `--color-surface-raised` (same pairs as the card). Colours are unchanged, so no new ratios.

Ratio columns: **L** light · **D** dark · **HL** high contrast light = sunlight · **HD** high contrast dark.

## Text on surfaces (min 4.5)

| Foreground on background | L | D | HL = sun | HD |
|---|---|---|---|---|
| `--color-text` on `--color-bg` | 16.99 | 17.78 | 21.00 | 21.00 |
| on `--color-surface` (card) | 18.26 | 16.12 | 21.00 | 21.00 |
| on `--color-surface-raised` (sheet) | 17.61 | 14.96 | 21.00 | 21.00 |
| on `--color-surface-sunken` (chip, hunk header) | 15.90 | 13.75 | 19.02 | 17.98 |
| on `--color-bg-sky` (top of page gradient) | 15.75 | 14.07 | 21.00 | 21.00 |
| `--color-text-secondary` on `--color-bg` | 7.34 | 9.24 | 13.26 | 15.47 |
| on `--color-surface` | 7.89 | 8.37 | 13.26 | 15.47 |
| on `--color-surface-raised` | 7.60 | 7.77 | 13.26 | 15.47 |
| on `--color-surface-sunken` (also disabled controls) | 6.87 | 7.14 | 12.01 | 13.24 |
| on `--color-bg-sky` | 6.80 | 7.31 | 13.26 | 15.47 |
| `--color-link` on `--color-bg` | 5.90 | 10.05 | 8.80 | 13.55 |
| on `--color-surface` | 6.35 | 9.10 | 8.80 | 13.55 |
| on `--color-surface-raised` | 6.12 | 8.45 | 8.80 | 13.55 |
| on `--color-surface-sunken` | 5.53 | 7.77 | 7.97 | 11.60 |
| on `--color-bg-sky` | 5.47 | 7.95 | 8.80 | 13.55 |
| `--color-danger` on `--color-bg` | 6.08 | 8.53 | 8.10 | 11.36 |
| on `--color-surface` | 6.54 | 7.73 | 8.10 | 11.36 |
| on `--color-surface-sunken` | 5.69 | 6.59 | 7.34 | 9.73 |
| on `--advisory-danger-bg` | 5.52 | 7.10 | 8.10 | 11.36 |
| on `--diff-remove-bg` | 5.56 | 7.10 | 8.10 | 11.36 |
| `--color-text` on `--color-accent-tint` (over card) | 15.27 | 11.63 | 16.59 | 15.30 |
| `--color-text-secondary` on `--color-accent-tint` (over card) | 6.60 | 6.04 | 10.47 | 11.27 |

## Buttons (text on the fill, min 4.5; the fill against its surround, min 3)

| Pair | L | D | HL = sun | HD |
|---|---|---|---|---|
| `--color-text-on-accent` on `--color-accent` (primary button, user bubble) | 6.35 | 5.52 | 8.80 | 13.55 |
| on `--color-accent-hover` | 7.31 | 5.13 | 10.79 | 15.77 |
| on `--color-accent-pressed` | 8.80 | 5.13 | 10.79 | 15.77 |
| `--color-accent` against `--color-surface` (button edge) | 6.35 | 3.20 | 8.80 | 13.55 |
| `--color-accent` against `--color-bg` | 5.90 | about 3.5 | 8.80 | 13.55 |
| `--color-accent-hover` against `--color-surface` | 7.31 | 3.44 | 10.79 | 15.77 |

**2026-12-16 change (dark primary button).** Dark fills moved from `#1f6fc4` / `#2575cc` (5.08 rest, 4.67 hover and pressed) to `#1d69bc` / `#206fc0` (5.52, 5.13), and every text-on-accent pair now has a 4.7 minimum in `pairs.json`. Tess's axe run measured 4.49 once; the checker saw only the token pair. The primary button is an opaque fill in `tokens.css` (not glass), so I could not confirm backdrop blending as the cause: it may be a hover or pressed frame mid-transition. Dark values above were computed by hand, not run: the orchestrator runs the checker. Ask Tess to log the button state when axe reports a ratio.
| `--color-border-control` against `--color-surface` (inputs, outlined buttons) | 4.51 | 5.63 | 21.00 | 21.00 |
| against `--color-bg` | 4.20 | 6.20 | 21.00 | 21.00 |
| against `--color-surface-sunken` | 3.93 | 4.81 | 19.02 | 17.98 |
| Disabled / busy button: `--color-text-secondary` on `--color-surface-sunken` | 6.87 | 7.14 | 12.01 | 13.24 |

The dark pressed fill is the hover fill on purpose: a darker blue would fall under 3:1 against the dark card, so "pressed" adds `scale(.98)` instead.

## Focus ring (3 px, 4 px in HC and sun; min 3 against every surface it can touch)

| Ring `--color-focus` against | L | D | HL = sun | HD |
|---|---|---|---|---|
| `--color-bg` | 5.90 | 10.05 | 8.80 | 13.55 |
| `--color-surface` | 6.35 | 9.10 | 8.80 | 13.55 |
| `--color-surface-raised` | 6.12 | 8.45 | 8.80 | 13.55 |
| `--color-surface-sunken` | 5.53 | 7.77 | 7.97 | 11.60 |
| Glass, worst backdrop (light glass over black, dark glass over white) | 4.83 | 5.83 | 8.80 | 13.55 |

## Glass (controls layer; fill 88 % opaque; composited over the worst backdrop)

Worst case for the light glass is pure black behind it (composite `#e0e0e0`, L 0.748); for the dark glass pure white behind it (composite `rgb(55 59 63)`, L 0.043). In HC and sun the fill is the opaque surface, so those columns are the plain surface ratios.

| Pair on glass | L (over black) | D (over white) | HL = sun | HD |
|---|---|---|---|---|
| `--color-text` | 13.89 | 10.32 | 21.00 | 21.00 |
| `--color-text-secondary` | 6.00 | 5.36 | 13.26 | 15.47 |
| `--color-link` (selected nav, text buttons) | 4.83 | 5.83 | 8.80 | 13.55 |

Over white (light) and over black (dark) every value is higher. The brand-blue backdrop `#0a5fb4` is also in `pairs.json` and sits between the two extremes. The earlier 72 % draft failed here (secondary text 3.96 over black), which is why the fill is 88 %: do not lower it.

## Score colours (non-text marks, min 3; words and numbers always use `--color-text`)

| Colour against `--color-surface` (ring arc, day bar) | L | D | HL = sun | HD |
|---|---|---|---|---|
| `--score-great` | 5.43 | 9.00 | 8.13 | 10.72 |
| `--score-good` | 6.35 | 9.10 | 8.80 | 10.84 |
| `--score-fair` | 5.93 | 9.79 | 8.56 | 11.66 |
| `--score-poor` | 6.54 | 7.73 | 8.10 | 9.20 |

| Colour against `--color-surface-sunken` (chip dot) | L | D | HL = sun | HD |
|---|---|---|---|---|
| great / good / fair / poor | 4.72 / 5.53 / 5.16 / 5.69 | 7.68 / 7.77 / 8.35 / 6.59 | 7.37 / 7.97 / 7.76 / 7.34 | 9.18 / 9.28 / 9.98 / 7.88 |

On the selected day chip (accent tint over the card) the four are at least 4.54 (L), 5.6 (D), 6.4 (HL) and 6.7 (HD).

**Colour is never the only signal (WCAG 1.4.1).** Great and Good, and Fair and Poor, have close luminance, and red/green confusions exist, so the colour is the third cue after the word (Great, Good, Fair, Poor) and the number (0 to 100). The ring also encodes the score as arc length, the day strip as bar length. This was reasoned, not simulated: run a colour-blindness simulation on the finished screens (Tess).

## Banners and advisories (icon + text + 4 px start edge; text uses `--color-text`)

| Pair | L | D | HL = sun | HD |
|---|---|---|---|---|
| `--color-text` on info / warn / danger bg | 16.0 / 16.5 / 15.4 | 14.0 / 13.5 / 14.8 | 21.00 (bg is white) | 21.00 (bg is black) |
| `--color-link` on info / warn / danger bg | 5.56 / 5.74 / 5.36 | 7.92 / 7.62 / 8.36 | 8.80 | 13.55 |
| Edge and icon on its own bg: info | 5.56 | 7.92 | 8.80 | 13.55 |
| warn | 5.36 | 8.19 | 8.56 | 11.66 |
| danger | 5.52 | 7.10 | 8.10 | 11.36 |

## Console diff

| Pair | L | D | HL = sun | HD |
|---|---|---|---|---|
| `--color-text` on add / remove line | 15.98 / 15.53 | 14.04 / 14.81 | 21.00 | 21.00 |
| line numbers `--color-text-secondary` on add / remove | 6.90 / 6.71 | 7.29 / 7.69 | 13.26 | 15.47 |
| edge `--diff-add-edge` on add bg | 4.75 | 7.85 | 8.13 | 10.72 |
| edge `--diff-remove-edge` on remove bg | 5.56 | 7.10 | 8.10 | 11.36 |
| hunk header `--color-text-secondary` on sunken | 6.87 | 7.14 | 12.01 | 13.24 |

Added versus removed is carried by the **glyph** (`+` / `−`), a **hidden word** ("Added line", "Removed line") and the **edge style** (solid bar versus dashed bar), never by colour alone.

## Google button (Google's light theme in every mode; see `auth.md`)

| Pair | All modes |
|---|---|
| `#1F1F1F` text on `#FFFFFF` | 16.48 |
| `#747775` stroke against `--color-surface` | L 4.53 · D 3.89 · HD 4.63 (against black) |
| against `--color-bg` | L 4.22 · D 4.29 |
| against `--color-surface-raised` | L 4.37 · D 3.61 |
| HC light and sun: stroke `#1F1F1F` against white | 16.48 |

The colours are Google's, not mine: <https://developers.google.com/identity/branding-guidelines> (light theme `#FFFFFF`, stroke `#747775`, text `#1F1F1F`; dark theme `#131314`, `#8E918F`, `#E3E3E3`, which are not used, see `auth.md` §2).

## Known limits

- Text on the page gradient is checked at its lightest and darkest stop (`--color-bg-sky`, `--color-bg`); the stops in between are between those two.
- Images of beaches are not used under text. If a photo is ever added, text sits on a solid chip, not on the photo.
- `--color-track` (ring track, shimmer) is decorative: the number and the word carry the value.
- Forced colours (Windows contrast themes) use system colours; see the `forced-colors` block of `tokens.css`. Not tested on Windows.
