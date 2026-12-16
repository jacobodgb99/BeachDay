# Beach Day visual design (Sable)

Owner: Sable (`ui-designer-apple-liquid-glass`). Status: build wave 1, 2026-12-15. Built by Remy (forecast, auth screens, info pages) and Otto (console UI) from these files. Interaction, flows and copy are Wren's (`docs/design/ux/`): where a spec shows sample words, **Wren's copy deck wins**.

The look is Apple's Liquid Glass *style* approximated in CSS, never Apple's assets, screens or trademarks. It must stay readable in bright sun, meet WCAG 2.2 AA, and degrade to solid surfaces for reduced transparency, increased contrast and browsers without `backdrop-filter`.

## Files

| File | What |
|---|---|
| `src/ui/tokens.css` | **The code.** Tokens for all modes, base elements, utilities and the shared component classes below. One import: `<link rel="stylesheet" href="/src/ui/tokens.css">` or `import "./tokens.css"` |
| `shell.md` | Page skeleton, sticky glass header, footer (How it works · Resources · Guide · Agents), skip link, Account button, sunlight switch, safe areas |
| `forecast.md` | Beach picker, today score card, reasons, advisories, day strip, NWS link, attribution, offline and stale banners, install hint, loading and error states |
| `console.md` | Agent cards, chat thread with streaming, job progress, proposal diff, Approve/Reject bar, confirm and re-auth dialogs, blocked states |
| `auth.md` | Sign in, sign up, code entry, forgot and reset, landing pages, Continue with Google, account sheet |
| `info-pages.md` | How it works, Resources, Guide |
| `contrast.md` | Every text and UI colour pair with its ratio in all four modes |
| `contrast/check-contrast.mjs`, `contrast/pairs.json` | The checker. Run it after any colour change |
| `icon.svg`, `icon-maskable.svg` | App icon art for Pip (see below) |
| `icons.svg` | Interface icon sprite, copied by Remy to `src/ui/assets/icons.svg` |
| `src/ui/assets/google-g.svg` | The Google "G", official colours |

## Principles

1. **Two layers.** Content (cards, charts, text, diffs, forms) sits on **solid** surfaces. **Glass** is only the controls layer: the sticky header, the Approve bar, the chat composer and a sheet's top bar. Never put long text, the score or an advisory on glass. (HIG Materials: "Don't use Liquid Glass in the content layer.", "Use Liquid Glass effects sparingly.")
2. **Colour is never the only signal.** Score = word + number + colour. Advisory = icon + text + edge. Diff line = glyph + hidden word + edge style + colour. Error = icon + text.
3. **Legible in sun.** Text is at least 6.8:1 in light mode already (`--color-text` 15.9 to 18.3:1, secondary 6.9 to 7.9:1), weights are 400 and up, and a one-tap **Sunlight mode** switches to pure white, text at least 12:1, 2 px strokes, 4 px focus ring, no shadows, no blur.
4. **Designed, not left to chance:** light, dark, increased contrast (light and dark), sunlight, reduced transparency and reduced motion are all in the tokens.
5. **Tokens only.** Components use `var(--…)`; no raw colours, sizes or font names. A missing token is a request to Sable. No inline `style=""` attributes (CSP `style-src 'self'`); set state through classes, ARIA attributes and SVG attributes.

## Layers and where glass is allowed

| Layer | Material | Used for | Class |
|---|---|---|---|
| Page | `--color-bg` with a sky gradient on top (so the glass has something to blur) | background | `body` |
| Content | Solid `--color-surface`, 1 px divider, `--elev-1` | cards, diff, messages, forms, link rows | `.card`, `.diff`, `.msg`, `.link-row` |
| Raised content | Solid `--color-surface-raised`, `--elev-3` | sheets, dialogs | `dialog.sheet` |
| **Controls (glass)** | `--glass-fill` 88 % + `blur(20px) saturate(180%)` + inner highlight | sticky header, Approve bar, composer, `.sheet__bar` | `.glass` plus `.site-header`, `.action-bar`, `.composer`, `.sheet__bar` |

Glass is **solid by default** and becomes translucent only inside `@supports (backdrop-filter)`. In reduced transparency, increased contrast and sunlight modes the tokens set `--glass-fill` to the opaque surface and `--glass-filter` to `none`. Three elevation levels only: `--elev-1` cards, `--elev-2` popovers and floating bars, `--elev-3` sheets.

## Appearance modes

| Mode | Trigger | What changes |
|---|---|---|
| Light | default | |
| Dark | `prefers-color-scheme: dark` | blue-black surfaces, lighter accent, tinted advisory backgrounds |
| High contrast | `prefers-contrast: more` | white or black page, `--color-text` pure black or white, 2 px strokes, 4 px focus ring, thicker ring (14 vs 10), icon stroke 2.5, body weight 500, no shadows, opaque glass |
| Sunlight | `html[data-appearance="sun"]` | Always light, same values as high contrast light, whatever the system says. A switch in the footer of the forecast and info pages sets it (`shell.md` §6) |
| Reduced transparency | `prefers-reduced-transparency: reduce` (limited support) | opaque glass |
| Reduced motion | `prefers-reduced-motion: reduce` | `--motion-*` become 0.01 ms, no shimmer, no spinner rotation, no caret blink, sheets fade (120 ms) instead of sliding |
| No `backdrop-filter` | `@supports not` (the default rule is solid) | opaque glass |
| Forced colours | `forced-colors: active` | system colours, borders kept (not tested on Windows) |

Contrast was designed for the worst backdrop behind glass, not the one on the designer's monitor: see `contrast.md`.

## Tokens (names describe purpose, not value; values live in `tokens.css`)

| Group | Tokens |
|---|---|
| Surfaces | `--color-bg`, `--color-bg-sky`, `--color-surface`, `--color-surface-raised`, `--color-surface-sunken`, `--color-track` |
| Text | `--color-text`, `--color-text-secondary`, `--color-text-on-accent`, `--color-link`, `--color-danger`, `--color-success` |
| Accent | `--color-accent` (+ `-hover`, `-pressed`, `-tint`), `--color-focus` |
| Lines | `--color-divider` (decoration), `--color-border-control` (3:1), `--stroke-hairline`, `--stroke-control`, `--stroke-focus`, `--stroke-edge`, `--focus-offset` |
| Score | `--score-great`, `--score-good`, `--score-fair`, `--score-poor` (hook classes `.score--great` etc. set `--score`) |
| Advisory | `--advisory-{info,warn,danger}-{bg,edge}` |
| Diff | `--diff-{add,remove}-{bg,edge}` |
| Glass | `--glass-fill`, `--glass-stroke`, `--glass-filter`, `--glass-elev` |
| Elevation | `--elev-1`, `--elev-2`, `--elev-3` |
| Google | `--google-btn-bg`, `--google-btn-text`, `--google-btn-stroke` |
| Type | `--font-sans`, `--font-mono`, `--text-large-title` 34 px, `--text-title-1` 28, `--text-title-2` 22, `--text-headline` 17 semibold, `--text-body` 17, `--text-callout` 16, `--text-subhead` 15, `--text-footnote` 13, `--text-caption` 12 (smallest), `--text-score` 48, `--text-code` 14; `--lh-*`; `--weight-*` |
| Space | `--space-1` 4 px, `-2` 8, `-3` 12, `-4` 16, `-5` 20, `-6` 24, `-8` 32, `-10` 40, `-12` 48 (rem) |
| Shape | `--radius-sm` 10, `--radius-md` 16, `--radius-control` 22 (capsule), `--radius-card` 20, `--radius-lg` 24, `--radius-sheet` 28, `--radius-pill` |
| Layout | `--target-min` 44 px, `--header-h` 56 px, `--content-max` 48 rem (was 40; the header row needs about 641 px for brand, four links and Account, and uses the same width as the content), `--content-max-wide` 64 rem, `--prose-max` 42 rem, `--z-*` |
| Motion | `--motion-fast` 160 ms, `--motion-base` 240, `--motion-sheet` 300, `--motion-fade` 120, `--ease-standard`, `--ease-spring` |

**Type.** System stack only: SF Pro on Apple devices, then `system-ui`, Segoe UI, Roboto. No web fonts, so CSP stays `'self'` and nothing blocks first paint. Sizes are `rem`, so iOS text size and browser zoom scale everything; test at 200 %. Body 17 px, nothing under 12 px, weights 400 to 700 only (never light weights; 500 body in high contrast and sunlight).

**Icons.** Own drawings in the SF style: 24 grid, 2 px stroke (2.5 in HC and sun), round caps and joins, no fill, `currentColor`. The set is `icons.svg` (names below). An icon is `<svg class="icon" aria-hidden="true"><use href="/assets/icons.svg#i-check"/></svg>` next to a text label, or inside a control whose `aria-label` names it. Never use SF Symbols files (Apple's licence). Selected or active state: heavier weight and a filled background pill, not colour alone.

Icon names: `i-check` `i-check-circle` `i-x-circle` `i-close` `i-circle` `i-spinner` `i-chevron-left` `i-chevron-right` `i-chevron-down` `i-refresh` `i-info` `i-alert` `i-alert-octagon` `i-external` `i-user` `i-lock` `i-send` `i-chat` `i-file` `i-wifi-off` and the weather and reason icons `i-sun` `i-cloud-sun` `i-cloud` `i-rain` `i-storm` `i-bolt` `i-wind` `i-wave` `i-thermometer` `i-drop`. Need another: ask Sable.

**Motion.** 160 to 300 ms, calm ease with a small spring on press and sheet entry. Nothing moves on scroll. Every duration is a token, so reduced motion is one block.

## App icon and install colours

- `icon.svg` is the master for Pip's pipeline (`src/pwa/make-icons.mjs`): a full-bleed 512 square, no transparency, no text, a half-set sun over a sea with two white wave lines. Every essential shape is inside the maskable safe zone (circle of radius 40 % = 204.8 around the centre; the farthest point is 139). One drawing therefore serves `any`, `maskable` and the 180 px apple-touch icon, as Pip's placeholder did. `icon-maskable.svg` is the same picture inside a tighter zone (radius 160) for use if a launcher crops harder.
- **Install colours to align (Pip):** the placeholder manifest says `background_color #FFF8EC`, `theme_color #0077B6`, which are not in this palette. Proposal: `background_color` and `theme_color` `#f4f7fa` (`--color-bg`); in `<head>` add `<meta name="theme-color" content="#f4f7fa" media="(prefers-color-scheme: light)">` and `<meta name="theme-color" content="#0b0d10" media="(prefers-color-scheme: dark)">`. `public/offline.css` copies colours by hand; match it to: light bg `#f4f7fa`, text `#0b1620`, muted `#46535f`, accent `#0a5fb4`, on-accent `#ffffff`, card `#ffffff`, line `#6b7885`; dark bg `#0b0d10`, text `#f2f5f8`, muted `#a9b4bf`, accent `#7cc0ff` with on-accent `#0b1620` (9.4:1), card `#16191d`, line `#8793a0`; increased contrast: text and line pure black or white.
- Splash screens: not designed (iOS 16.4+ builds one from `background_color` and the icon). Say so if Pip wants a custom set.

## Class-name index (build exactly these; defined in `tokens.css` unless marked "markup only")

| Area | Classes |
|---|---|
| Layout | `.page`, `.container`, `.container--wide`, `.stack` (`--tight`, `--loose`), `.cluster` (`--between`), `.view-head`, `.console-layout`, `.console-sidebar` |
| Shell | `.skip-link`, `.site-header` (with `.glass`), `.site-header__inner`, `.site-header__spacer`, `.brand`, `.brand__mark`, `.site-nav`, `.site-footer`, `.site-footer__nav`, `.site-footer__row` |
| Material | `.glass`, `.card` (`--flush`), `.card__title`, `.card__meta`, `dialog.sheet`, `.sheet__bar`, `.sheet__title`, `.sheet__body`, `.skeleton` |
| Controls | `.btn` (`--primary`, `--danger`, `--quiet`, `--icon`, `--block`), `.btn-google`, `.btn-google__icon`, `.link-action`, `.link-external` |
| Forms | `.field`, `.field__label`, `.field__hint`, `.field__error`, `.field__row`, `.input` (`--code`), `.select`, `.textarea`, `.divider-or`, `.auth-card`, `.auth-status` |
| Status | `.chip` (`--mono`), `.chip__dot`, `.banner` (`--info`, `--warn`, `--danger`), `.banner__icon`, `.banner__body`, `.banner__title`, `.banner__text`, `.banner__actions`, `.icon` (`--sm`), `.sr-only` |
| Score | `.score--great`, `.score--good`, `.score--fair`, `.score--poor`, `.score-ring`, `.score-ring__track`, `.score-ring__arc`, `.score-ring__center`, `.score-ring__value`, `.score-ring__unit`, `.score-card`, `.score-card__label`, `.score-card__window`, `.score-card__meta`, `.reasons`, `.picker`, `.picker__label`, `.attribution` |
| Day strip | `.day-strip-wrap`, `.day-strip`, `.day-chip`, `.day-chip__dow`, `.day-chip__date`, `.day-chip__score`, `.day-chip__label`, `.day-chip__bar`, `.day-chip__bar-track`, `.day-chip__bar-fill` |
| Console | `.agent-grid`, `.agent-card` (`__head`, `__name`, `__persona`, `__badges`, `__personality`, `__knowledge`, `__files`, `__actions`), `.thread`, `.msg` (`--user`, `--error`, `--streaming`), `.msg__author`, `.msg__body`, `.msg__status`, `.composer`, `.steps`, `.step` (`--done`, `--running`, `--failed`), `.step__icon`, `.step__text`, `.step__state`, `.diff`, `.diff__head`, `.diff__path`, `.diff__stat`, `.diff__table`, `.diff-line` (`--add`, `--remove`, `--hunk`), `.diff-line__no`, `.diff-line__mark`, `.diff-line__code`, `.diff-note`, `.action-bar` |
| Info | `.prose`, `.lead`, `.link-list`, `.link-row`, `.link-row__title`, `.link-row__text`, `.link-row__host`, `.guide-steps`, `.guide-steps__title`, `.table-wrap`, `.table` |
| Utility | `.sr-only`, `.text-secondary`, `.text-footnote`, `.text-subhead`, `.text-title-2`, `.text-headline`, `.text-mono`, `.text-center`, `.nowrap`, `.tabular`, `.mt-0`, `.mb-0` |

A class you need that is not here: name it in the spec of the area and ask Sable; do not invent a look.

## Hand-off rules

- Remy and Otto import `tokens.css` once per entry HTML (Vite bundles it). Screens add their own layout CSS in their own files, using tokens only, and never override a shared class's colours.
- Text from data, the model or the API is set with `textContent` (the diff code cells, chat bodies and job events too). Nothing in these specs needs `innerHTML`.
- Targets are 44 px: `.btn` and `.input` already enforce it. A control smaller than 44 px (the 28 px `.chip` is not a control) needs a padded hit area.
- Every state in a component's table is built, or the gap is written down. Tess tests states, not only the default.
- Set `<html lang="en">`, `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` (needed for the safe-area `env()` values in standalone mode).

## Sources

- Apple HIG Materials <https://developer.apple.com/design/human-interface-guidelines/materials>, Adopting Liquid Glass <https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass>, Color, Dark Mode, Accessibility, Typography, Motion, Icons, App icons (HIG, links in `knowledge/ui-designer-apple-liquid-glass/docs/`).
- MDN: `backdrop-filter`, `prefers-reduced-transparency`, `prefers-contrast`, `prefers-reduced-motion` (see `knowledge/ui-designer-apple-liquid-glass/docs/web-translation-backdrop-filter-and-media-queries.md`).
- WCAG 2.2: 1.4.1, 1.4.3, 1.4.11, 2.4.11, 2.5.8, 3.3.8.
- Google Sign in with Google branding guidelines <https://developers.google.com/identity/branding-guidelines> (fetched 2026-12-15 for the colours and padding quoted in `auth.md`).
- Maskable icon safe zone: web.dev maskable icons (as cited in `src/pwa/make-icons.mjs`).
