# Info pages: How it works, Resources, Guide

Owner: Sable. Build: Remy (`how-it-works/index.html`, `resources/index.html`, `guide/index.html`, `src/ui/pages/**`). Content and copy: Wren. Same shell as every page (`shell.md`): glass header, solid content, footer with the four links. The page you are on has `aria-current="page"` in the nav and footer.

All three pages are **long text on solid surfaces**: no glass, no images of text, no light weights. Body 17 px at 1.6 line height inside `.prose` (max 42 rem; at 320 px it fills the width), headings in order (`h1`, then `h2`, then `h3`, no skipped levels), links underlined (colour is not the only cue).

## 1. Common anatomy

```html
<main id="main" class="container" tabindex="-1">
  <h1>How it works</h1>
  <p class="lead">One sentence that answers the page's question.</p>
  <div class="prose"> <h2>…</h2> <p>…</p> … </div>
</main>
```

| Part | Class and spec |
|---|---|
| Title | `h1` 34 px bold, 8 px under it the `.lead` (22 px medium, `--color-text`, line height 1.35) |
| Body | `.prose`: 17 px, line height 1.6, paragraphs 12 px apart; `h2` 28 px with 32 px above and 12 px below; `h3` 22 px with 24 px above; `ul` and `ol` indented 24 px, 8 px between items |
| Inline code | `:not(pre) > code` on `--color-surface-sunken`, 1 px divider, radius 6 px |
| Code blocks | `.prose pre`: sunken fill, 1 px divider, 16 px radius, 14 px mono, **`overflow-x: auto` with `tabindex="0"` and an `aria-label`** so keyboard users can scroll it; never wrap commands mid-token. Text 15.9:1 or better on sunken |
| Callouts | `.banner` (`--info` for notes, `--warn` for cautions), same rules as the forecast: icon + text + edge |
| Links | global `a`: `--color-link`, underlined 1 px (2 px on hover), 4 px offset. Links to other sites carry the `i-external` icon and "(opens in a new tab)" in `.sr-only` if they open a new tab |
| Back link | none needed (header and footer give a way out); in the standalone app the header brand returns to `/` |

States: static pages have no loading, empty or error states except **offline**: if a page is not cached, `offline.html` shows (Pip). Anchor targets (`:target`) get `scroll-margin-block-start` from the `scroll-padding` set on `html`, so a heading is never hidden under the sticky header.

## 2. How it works (`/how-it-works/`)

Purpose: explain the score without implying safety (D-002). Sections, in order:

1. **The question** (`lead`).
2. **Where the data comes from**: Open-Meteo forecast and marine, called from the phone; attribution line in `.attribution` style (text secondary 13 px with underlined links) and a link to the CC BY 4.0 licence.
3. **How the score is built**: a `.table-wrap` holding `table.table` (columns: Factor, What we look at, Weight; six rows from `docs/01` §4.2). `.table-wrap` is `role="region"`, has an `aria-label` and `tabindex="0"` (it scrolls sideways at 320 px). Header cells on `--color-surface-sunken`, 1 px dividers, 15 px text, `scope="col"`.
4. **The four labels**: a legend, one row each in a `ul.stack--tight`: `.chip.score--great` (dot + word "Great"), the range "80 to 100", and one sentence. The word is in the chip, so the colour dot is decoration (3:1 on the chip, `contrast.md`). Order Great, Good, Fair, Poor.
5. **Advisories**: lightning, heat, UV, fog, high surf, with the same banner look as the forecast (one example banner per kind, static).
6. **What the score is not**: a `.banner--info` (icon `i-info`): "A good score means good conditions, not safe water" (Wren's fixed copy), "Swim near a lifeguard and obey beach flags", and a link "Official rip current forecast (National Weather Service)" (`.link-action` with `i-external`).
7. **Installing** (short): add to Home Screen steps for iPhone and Android as an `ol`.

## 3. Resources (`/resources/`)

Every link the project relies on, in groups. Layout: for each group an `h2` and a `ul.link-list`; each item is one **`a.link-row`** (the whole row is the target, at least 44 px tall, 12 × 16 px padding, 16 px radius, 1 px divider, solid card fill):

```html
<li><a class="link-row" href="https://open-meteo.com/en/docs" rel="noopener noreferrer">
  <span><span class="link-row__title">Open-Meteo forecast API</span>
        <span class="link-row__text">What the app calls for weather. Free for non-commercial use.</span>
        <span class="link-row__host">open-meteo.com</span></span>
  <svg class="icon" aria-hidden="true"><use href="/assets/icons.svg#i-external"/></svg></a></li>
```

- The title is the link text in `--color-link`, underlined; the description is `--color-text-secondary` 15 px (7.89:1 on the card); the host is 13 px mono so people see where they are going. The trailing `i-external` icon appears on external links only; internal ones (`/guide/`, `/how-it-works/`) show `i-chevron-right`.
- Groups (Remy fills the links from Wren's list): **The app and data** (Open-Meteo docs, marine docs, licence, <https://mcp-api.netlify.app/>), **Safety** (NWS Miami surf zone forecast, NWS lightning safety, Florida beach flag program), **Build and deploy** (Netlify docs, Vite, Supabase Auth, Anthropic API docs, GitHub repo), **Inside Beach Day** (`/guide/`, `/how-it-works/`).
- States: default · hover (≥ hover devices: `--color-surface-sunken`) · focus (3 px ring around the row, offset 2 px; 4 px in HC and sun) · pressed (no transform) · visited (no change, links are not tracked by colour).
- Long URLs and hosts wrap (`overflow-wrap: anywhere`); nothing truncates.

## 4. Guide (`/guide/`)

The step-by-step setup and deploy guide. Layout:

1. `h1`, `.lead`, then a **"On this page" card** (`nav aria-label="On this page"` in a `.card`): an `ol` of anchor links to the steps (44 px rows).
2. `ol.guide-steps`: each step is `li > h2.guide-steps__title` (so it is in the heading outline) plus a `.prose` body. A numbered disc sits in the start gutter: 36 px circle, `--color-accent` fill, `--color-text-on-accent` number (6.35:1; HC 8.80), 48 px start padding for the text. The number is also in the heading text order (the `ol` provides it to screen readers; the disc is `::before` with counter, which assistive tech does not read twice).
3. Commands: `.prose pre` blocks (focusable, scrollable). A **Copy** `.btn` (outlined, 44 px, `i-check` after success, label changes to "Copied", a polite status) is optional; if built it sits above the block at the end of a `.cluster cluster--between` row with the block's caption. Never auto-select.
4. Cautions (secrets, tokens, the approval step): `.banner--warn` with `i-alert`; confirmations of success: `.banner--info` with `i-check-circle`.
5. Environment variables are listed in a `table.table` inside a `.table-wrap` (name in mono, where it is set, secret or not). **Never** show or ask for a real value; the page says where to put it, not what it is. The only `VITE_` variables are the two public Supabase ones.
6. The last step links to `/resources/` and the console (`/console/`).

States: static. A step that depends on a screenshot has the text alternative in the prose, never an image of text.

## 5. Acceptance (for Tess)

- `h1` once, heading levels never skip, landmarks `header`, `main`, `footer`, nav links current.
- Every `pre` and `.table-wrap` that can scroll is reachable by keyboard and has a name.
- Link rows are 44 px or taller; 200 % zoom at 320 px: no truncated text, only the table and code blocks scroll.
- Lines never exceed about 70 characters on wide screens (`--prose-max`).
- axe clean in light, dark, HC and sunlight; contrast per `contrast.md`.
- No page says "safe to swim" or "no danger".
