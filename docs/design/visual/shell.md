# Shell: header, footer, page skeleton

Owner: Sable. Build: Remy (every page), Otto (console). Flows, copy and the Account sheet behaviour: Wren (`docs/design/ux/`). Tokens and classes: `src/ui/tokens.css`, index in `README.md`.

## 1. Page skeleton (every entry HTML)

```html
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#f4f7fa" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#0b0d10" media="(prefers-color-scheme: dark)">
  <title>Beach Day: South Florida beach forecast</title>   <!-- every view sets its own title (WCAG 2.4.2) -->
  <!-- tokens.css is imported from the entry script so Vite bundles and hashes it -->
</head>
<body class="page">
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="site-header glass"> … §2 … </header>
  <main id="main" class="container" tabindex="-1"> … the page … </main>
  <footer class="site-footer"> <div class="container"> … §3 … </div> </footer>
</body>
```

- `body.page` is a flex column at least one screen tall, so the footer sits at the bottom of short pages. `main` grows; it gets `padding-block` from `.page > main` and `padding-inline` (with safe areas) from `.container`.
- `.container` is 48 rem wide (forecast, auth, info). The console uses `.container.container--wide` (64 rem) and `.console-layout`. `.site-header__inner` has the same max width and side padding as `.container` (wide when the page contains `.container--wide`), so the brand and Account sit on the content edges. 48 rem, not 40: brand, four links and Account need about 641 px (peer review, wave 3).
- `viewport-fit=cover` is required, otherwise the `env(safe-area-inset-*)` values are 0 in the installed app. With it, the header pads under the status bar and the footer clears the home indicator.
- Sunlight mode also updates the `theme-color` metas to `#ffffff` (Remy, with the switch).

## 2. Sticky header (glass, the one permanent controls bar)

```html
<header class="site-header glass">
  <div class="site-header__inner">
    <a class="brand" href="/"><img class="brand__mark" src="/icons/icon-192.png" alt="" width="32" height="32"><span>Beach Day</span></a>
    <nav class="site-nav" aria-label="Site"> <ul> …4 links… </ul> </nav>   <!-- from 48 rem up only -->
    <span class="site-header__spacer"></span>
    <button class="btn btn--quiet btn--icon" type="button" aria-label="Account"> <svg class="icon" aria-hidden="true"><use href="/assets/icons.svg#i-user"/></svg> </button>
  </div>
</header>
```

| Property | Value |
|---|---|
| Position | `position: sticky; top: 0; z-index: var(--z-header)` |
| Height | `--header-h` 56 px **plus** `env(safe-area-inset-top)` of top padding; left and right padding add `env(safe-area-inset-left/right)` (landscape notch) |
| Material | `.glass`: `--glass-fill` 88 % + blur 20 px + saturate 180 %, 1 px `--glass-stroke` on the bottom edge only, inner highlight. Solid in reduced transparency, high contrast, sunlight and without `backdrop-filter` |
| Content | Brand (44 px tall target, 32 px mark, 17 px bold) · nav (≥ 48 rem) · spacer · Account button (44 × 44, icon `i-user`, `aria-label="Account"`) |
| Phone (< 48 rem) | Brand and Account only. The four site links live in the footer, which is the last thing on every page; nothing scrolls sideways and nothing needs a hamburger |
| ≥ 48 rem | The four links appear inline: How it works · Resources · Guide · Agents (`.site-nav a`, 44 px tall, 16 px medium). The current page: `aria-current="page"`, bold, accent tint, underline 2 px (more than colour) |
| Text colours | `--color-text` (13.9:1 worst case) for brand and nav, `--color-link` for the selected glyphs (4.83:1 worst case) |

Variants: **Forecast, info, console** show brand, nav and Account. **Auth landing pages** (`/auth/confirm`, `/auth/callback`) show brand only plus a "Back to the forecast" link in the page, no Account (the page is the sign-in). Account on the console is optional; if shown it opens the same sheet as everywhere (consistent help 3.2.6: it is always the trailing icon).

Header states (Account and nav links): default · hover (≥ hover devices only: accent tint) · pressed (`scale(.98)`, none in reduced motion) · focus (3 px ring, 4 px in HC and sun, `--color-focus`, offset 2 px; the glass has no `overflow: hidden`, so the ring is never clipped) · selected (`aria-current`) · disabled (never; hide instead).

**Focus is never obscured (WCAG 2.4.11).** `html { scroll-padding-block-start }` equals header height plus safe area plus 16 px, so tabbing or `focus()` scrolls an element below the bar. Where a bottom bar exists (`.action-bar`, `.composer`) `html:has(…)` adds 9 rem of bottom scroll padding. Neither bar may cover the focused control; test with Tab and a 200 % zoom.

Motion: none on the header. No hide-on-scroll (a bar that moves is a motion risk and a thumb-reach cost).

## 3. Footer (not sticky, not glass: it is content)

```html
<footer class="site-footer">
  <div class="container">
    <nav aria-label="More about Beach Day">
      <ul class="site-footer__nav">
        <li><a href="/how-it-works/">How it works</a></li> <li><a href="/resources/">Resources</a></li>
        <li><a href="/guide/">Guide</a></li> <li><a href="/console/">Agents</a></li>
      </ul>
    </nav>
    <div class="site-footer__row"> <p class="mb-0">…one line of copy (Wren)…</p> <button class="btn" type="button" aria-pressed="false">Sunlight mode</button> </div>
  </div>
</footer>
```

- The four links are in the same order on every page; the current page link has `aria-current="page"` (bold, tint, underline).
- Links are `--color-link` on `--color-bg` (5.90:1 light, 10.05 dark; HC 8.80 and up), 44 px tall, 13 px footnote around them, `padding-block-end` adds the bottom safe area.
- `.site-footer__row` wraps on phones: copy first, the switch under it.
- Footer text is `--color-text-secondary` 13 px (7.34:1 or better). Attribution to Open-Meteo is **not** in the footer: it lives in the forecast details card (`forecast.md` §10) so it stays next to the data it credits.

## 4. Skip link

`.skip-link` is the first focusable element: hidden above the viewport (`translateY(-300%)`), at focus it appears top-leading under the safe area, accent fill, white text (6.35:1; HC 8.80), 44 px tall. It moves focus to `main` (`tabindex="-1"`; no ring on programmatic focus).

## 5. Account sheet and dialogs from the shell

The Account button opens `dialog.sheet` (see `auth.md` §9). On phones the sheet rises from the bottom (rounded top corners 28 px, full width, bottom safe area padding); from 40 rem it is a centred 34 rem panel. Backdrop `rgb(0 0 0 / .5)`. Entry: slide up 24 px and fade, 300 ms spring; reduced motion: fade 120 ms. Esc and the Close button dismiss; focus returns to the Account button.

## 6. Sunlight switch

| Item | Spec |
|---|---|
| Control | `button.btn[aria-pressed]` in the footer row of the forecast and info pages, label "Sunlight mode" (Wren owns the words). Pressed state shows `i-sun` and a heavier border (`--stroke-control` is 2 px in that mode) and bold label, not just a tint |
| Effect | `document.documentElement.dataset.appearance = "sun"` (remove the attribute to turn off) plus the `theme-color` metas to white. Instant, no transition |
| Stored | Remy persists the choice (storage key and mechanism are Remy's, `localStorage` is fine on the forecast and info pages) and applies it before first paint to avoid a flash. **Open question for Ward and Otto:** console rules allow only Supabase's session key in storage on the console. Proposal: the console and auth pages do **not** read the preference and show no switch; they follow the OS (dark, high contrast). If Ward allows one boolean there, the console reads it too |
| Why a switch | No web API reports sunlight (the `light-level` media feature is not supported). The switch is the honest control; high contrast users get the same look automatically through `prefers-contrast: more` |

## 7. Responsive and zoom

| Width | Behaviour |
|---|---|
| 320 px | Single column. Header: brand and Account. Cards full width minus 16 px (+ safe areas). The score card stacks ring above text below 360 px (`max-width: 22.5rem`). No horizontal scroll except the day strip and code `pre` blocks (both have keyboard alternatives or `tabindex="0"`) |
| 360 to 430 px | The design target. Single column |
| 48 rem | Header shows inline nav |
| 64 rem | Console uses two columns (`.console-layout`, 20 rem sidebar) |
| 200 % text zoom | All sizes are `rem`; `.btn` grows, never clips (min-height, not height); header height is a minimum, so wrapped brand text grows it. Test Spanish (about 30 % longer) at 320 px |
| Landscape phone | Safe-area left and right padding on header and `.container`; the sheet is capped at 90 dvh and scrolls |

## 8. Shell acceptance (for Tess)

- Header and footer exist on every page with the four links in the same order; the current link has `aria-current="page"`.
- Tab order: skip link, brand, (nav), Account, main content, footer links, sunlight switch.
- With `viewport-fit=cover` and a notch emulation, no text sits under the status bar or home indicator.
- Focused elements are never under the sticky header or action bar.
- In forced `prefers-contrast: more`, sunlight, and `prefers-reduced-transparency` emulation (class forced), `getComputedStyle(header).backdropFilter` is `none` and the background is opaque.
- axe: no violations in light, dark, high contrast and sunlight.
