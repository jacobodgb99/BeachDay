# Info pages: How it works, Resources, Setup guide

Owner: Wren. Builds: Remy (`how-it-works/`, `resources/`, `guide/` entries). Words: `src/copy/pages.en.json` (shared strings in `src/copy/en.json`). Status: ready to build. Decisions that apply: D-002 (safety wording), D-007 (sign-in; the guide mirrors `docs/architecture/auth.md` §14).

**The answer:** three plain reading pages. One `<h1>`, a short "On this page" list, sections in a fixed order, links in the footer of every screen. No scripts needed except the Copy buttons on the guide.

## 1. Shared layout

| Part | Rule |
|---|---|
| Skip link | First focusable item: "Skip to main content" (`skip.toContent`) to `<main id="main">`. |
| Top | "Back to the forecast" (`nav.backToForecast`), a normal link to `/`, same tab. |
| `<h1>` | `page.<name>.title`. Then `page.<name>.intro` as one paragraph. |
| Contents | `<nav aria-label>` with `page.toc` ("On this page") as a visible `<h2>`, then an `<ol>` of links to each section's `id`. It is short, so it always shows. |
| Sections | `<section aria-labelledby>`, each with an `<h2>` (how, resources) or an `<h2>` that includes the step number (guide). `id` = the `_structure` id (`how-score`, `res-weather`, `guide-netlify`). |
| Bottom | "Back to top" (`page.backToTop`, link to `#main`) and "Back to the forecast". |
| Footer | The same footer as the forecast: How it works, Resources, Setup guide, and "Weather data by Open-Meteo.com" with its link (AC-F15). The current page is marked `aria-current="page"`. |
| Language | `<html lang="en">`. Titles: `<title>` = page title + " · Beach Day". |
| Width | One column, max about 70 characters per line. Text reflows at 320 px and at 200 % zoom with no sideways scroll (WCAG 1.4.10), except code blocks, which scroll inside their own box (focusable, `tabindex="0"`, labelled). |
| Anchors | Links to a section move focus to the section heading (`tabindex="-1"` on the heading) so screen readers read it. Scroll offset is not hidden by any sticky bar (WCAG 2.4.11): there is no sticky bar on these pages. |
| Motion | No animation. Reduced motion is respected by default. |

Links:
- **External** (any `https://` outside this site) open in a new tab with `rel="noopener noreferrer"`. They show the external icon (Sable's spec) and an accessible name from `link.external.a11y` (the link text plus "opens in a new tab"). The icon is not the only cue: the sentence on each page also says other sites open in a new tab (`page.resources.intro`).
- **Internal** links open in the same tab.
- Link text says where it goes. Never "click here".
- Targets are at least 44 px high; list items have space so two links never touch.

## 2. How it works (`/how-it-works/`)

Purpose: answer "what does this app do, and what does it not promise?" for a beachgoer who has 30 seconds, then for a curious reader.

Order and blocks come from `pages.en.json` `_structure.how`. Each entry gives a section `id` and its `blocks` in order:

- A string such as `"p1"` is a paragraph: key `how.<id>.p1`.
- A string such as `"li1"` is a list item and an array of them is **one `<ul>`**: keys `how.<id>.li1` and so on.
- The section heading key is `how.<id>.title`.

Sections, in order: what it does, the score, which hours count, what goes into the score, what pulls it down, rip currents/flags/lightning, where the data comes from, updates and offline, add it to your phone, the agents and the console, from approval to a live change, privacy.

Rules:
- The rip-current section repeats the fixed safety wording and the exact link "Official rip current forecast (National Weather Service)" (`link.rip`, `exact`). The words "safe to swim" appear nowhere, not even as a negative.
- The score section says what the number means: conditions, not water safety. The first screen of the page must reach that sentence without scrolling at 390 px wide, so section 1 is kept to two short paragraphs.
- The "agents" and "approval" sections explain that a change reaches the live site only after the project lead clicks Approve. They don't need a sign-in to read.
- The privacy section is plain: what is stored on the phone (chosen beach, install hint choice), what the weather service sees, what sign-in stores. No jargon.
- Inline file names and variable names (`localStorage`, `netlify.toml`) are written in `<code>`.

## 3. Resources (`/resources/`)

Purpose: every link the project relies on, grouped, with one line saying why you would open it.

Order and items come from `_structure.resources`: nine groups, each `{ group, items[] }`. The ninth, `tools` ("Build and test tools"), was added 2026-12-16: TypeScript <https://www.typescriptlang.org/docs/>, Vite <https://vite.dev/guide/>, Vitest <https://vitest.dev/guide/> and Playwright <https://playwright.dev/docs/intro>. The last three are already cited in `docs/` and `knowledge/`; the TypeScript and Vite pages were opened on 2026-12-16 and are the official sites' own docs.

- Group heading: `res.group.<group>.title` as an `<h2>`; the group is a `<section>`.
- Each item is one `<li>` in a `<ul>` (not a table; it reads better at narrow widths):
  - Link: text `res.<item>.title`, `href` `res.<item>.url`.
  - One line below: `res.<item>.note`.
- Item titles are the official page titles, so Title Case is allowed there (`caseExempt` in `_meta`).
- Only URLs already cited in `docs/` appear. Remy never adds a link at build time; if a link is missing, ask Wren.
- The first item of the "project" group is the repository; the guide and how-it-works items are **internal** links (same tab, no icon).
- No counts, no "new" badges, no sorting controls. The page is short enough to scan.

Quick jump: the contents list has one entry per group. Nine entries fit without a collapse control.

## 4. Setup guide (`/guide/`)

Purpose: take a person who has a copy of the code to a working site and an Agents page, in a safe order. The guide mirrors `docs/architecture/auth.md` §14 steps 1 to 11 and the environment table in `docs/03-architecture.md` §7. Commits stay off until the security expert's release gate passes (D-007); the "security" step says so.

### 4.1 Structure

`_structure.guide` is an ordered list of steps. Each entry:

| Field | Meaning | Keys |
|---|---|---|
| `id` | Step id | heading `guide.<id>.title` |
| `intro` | `true`: one paragraph before the list | `guide.<id>.intro` |
| `steps` | Number of items in the ordered list | `guide.<id>.s1` … `s<steps>` |
| `check` | `true`: a "Check" line after the list | `guide.<id>.check` |
| `code` | Optional code blocks: `label` key and `lines` keys | see 4.3 |
| `env` | Optional environment table: the variable names in order | see 4.4 |

Fifteen steps: needs, repo, netlify, supabase, urls, google, email, keys, env, deploy, migration, promote, console, security, after.

Each step renders as:
1. `<h2>` with the visible number: `guide.step.label` ("Step 3 of 15") in a small line above the title (not inside the heading text, so the contents list stays short; the label is read first through `aria-describedby`, not required).
2. Intro paragraph, if any.
3. `<ol>` of the sub-steps. Each `<li>` is one action. Text is plain; names of buttons in other products are shown as written there.
4. Code blocks and the env table, if any, **after** the list they belong to.
5. A "Check" line (`guide.check.label` + `guide.<id>.check`) in a quiet box with a text label, not only an icon or colour. It says how the person knows the step worked.

The secrets warning `guide.warning.secrets` sits **once**, at the top, under the intro, in the warning style (icon + text + a border; not colour alone).

The contents list on this page has 15 entries. It is an `<ol>`, so the numbers match the step labels.

### 4.2 Progress

No saved progress, no checkboxes, no account. Nothing is stored. A person can use the browser's own "Find" and the contents list. (A checklist that is lost on reload is worse than none.)

### 4.3 Code blocks and Copy

For each entry in `code`:
- A small heading line with the `label` text (a `<p>` with an id).
- `<pre tabindex="0" role="region" aria-labelledby="…"><code>` with the `lines` joined by newlines. All strings go in with `textContent`.
- A **Copy** button after the block (`guide.copy`, accessible name from `guide.copy.a11y` with `{what}` = the label). Target at least 44 by 44 px, visible focus ring.
- After a click: the button text changes to `guide.copied` for 2 seconds and a polite live region says the same. On failure: `guide.copyFailed` in the live region, and the text stays selectable.
- **Literal rule:** the strings under `guide.*.code.*` and `guide.env.*` are never run through the `{placeholder}` filler. `{{ .Token }}` and `<project-ref>` are real text, not placeholders. Remy renders these keys with a function that does no interpolation.
- If the Clipboard API is missing (older browsers, or insecure context), hide the button; the text still works. Selecting a block is possible with one tap-and-hold.

### 4.4 Environment table

Used by the "env" step.
- Real `<table>` with a `<caption>` (`guide.env.title`), headers `guide.env.col.name` ("Variable") and `guide.env.col.what` ("What to put there"), `scope="col"` on headers and `scope="row"` on the name cells.
- One row per name in `env`; the second cell is `guide.env.<NAME>`.
- Names are in `<code>` and may break only at underscores. The table never makes the page scroll sideways at 320 px. Under 480 px wide, Remy shows the same text as a definition list (`<dl>`: name, then description) instead of the table. Don't fake it with `display: block` on table parts, which breaks the table semantics.
- No values are ever shown. The table says what to put; the person pastes it in Netlify.
- The four notes (`guide.env.s1`–`s4`) follow the table as a list.

### 4.5 What the steps say, in short

| # | Step | Outcome |
|---|---|---|
| 1 | Needs | Accounts and tools ready (GitHub, Netlify, Supabase, Google Cloud, Anthropic, a terminal) |
| 2 | Repo | A copy of the repository on your GitHub account |
| 3 | Netlify | A site linked to that copy, not yet deployed to the public |
| 4 | Supabase | A project with email sign-in on and sign-up set as you chose |
| 5 | URLs | Site URL and redirect list set, so sign-in returns to the right place |
| 6 | Google | "Continue with Google" works end to end |
| 7 | Email | The confirmation and reset emails use the project templates (copied verbatim) |
| 8 | Keys | You know which keys are public and which must never be set |
| 9 | Env | The nine variables are in Netlify |
| 10 | Deploy | First deploy; the forecast works |
| 11 | Migration | The `profiles` table and its rules exist |
| 12 | Promote | Your user is `super_admin` (two SQL lines) |
| 13 | Console | You can sign in and see the agent list |
| 14 | Security | Commits stay off until the security review passes; then turn them on, record the credit number on the Agents page, and try one docs-only change |
| 15 | After | What to check each month (token expiry, credits, spend limit), and that agent and knowledge changes reach the console only at the next app deploy |

Step 1 also asks for two-step sign-in on the GitHub, Netlify, Google and Supabase accounts (Ward F-08).

This table is for the reader of this doc. The page itself shows only the step text from `pages.en.json`.

### 4.6 Writing rules for guide text

- Each sub-step starts with a verb ("Open", "Click", "Paste").
- One action per sub-step. If a sub-step needs a screenshot to be understood, rewrite the sub-step.
- Names of buttons and menu items use the other product's spelling, in sentence flow, not in quotes unless needed for clarity.
- No sentence promises that the site is "secure" or the water is "safe". Statements about security say what the setup does (for example, which keys are never set).
- Costs are stated as facts from `docs/decisions.md` D-004 (each production deploy uses 15 of 300 monthly credits; docs, agents and test-only commits do not deploy).

## 5. States

These pages are static, so there is no loading or error state for the content. The edge cases:

| Case | Behaviour |
|---|---|
| Offline | The three pages are in the service worker precache (Pip). If one is missing, the service worker shows `public/offline.html`. |
| JavaScript off | **Accepted gap for this build (decision below):** the pages are drawn by script, so with JavaScript off a `<noscript>` line (`noscript.message`) is all that shows. |
| Copy not allowed | `guide.copyFailed`. |
| Print | Single column, links show their URL after the text (`a[href^="http"]::after`), Copy buttons hidden. |
| Very long words/URLs | Wrap with `overflow-wrap: anywhere` in notes; never clip. |
| A key is missing from the deck | Build fails in the copy lint (AC-I8); the page never shows a key name. |

## 6. Accessibility notes (WCAG 2.2 AA)

- One `<h1>`; `<h2>` for sections; `<h3>` only inside a section if needed. No skipped levels.
- Landmarks: `<header>`, `<nav aria-label>` for the contents and for the footer links (`footer.nav.a11y`), `<main>`, `<footer>`.
- Text contrast at least 4.5:1 and non-text contrast (icons, focus ring, borders) at least 3:1: Sable's tokens.
- Focus visible and not hidden (2.4.7, 2.4.11); the skip link is visible on focus.
- Target size at least 44 px for every link in a list or button, and at least 24 px by spec for inline links (2.5.8).
- Don't use colour alone: the warning box has an icon and a text label ("Warning" through the box heading), the "Check" box has the word "Check".
- Copy buttons have an accessible name that says what is copied; the result is announced politely.
- No drag, hover-only or timing-based content.
- Text spacing override (1.4.12) does not clip: boxes grow with the content.
- Link purpose is clear from the link text plus its note line.

## 7. Acceptance criteria

- **AC-I1** Each page has one `<h1>`, a skip link, an "On this page" list that links to every section, and header and footer links to the other two pages.
- **AC-I2** At 320 px wide and at 200 % zoom no page scrolls sideways; code blocks scroll inside their own box and can be focused.
- **AC-I3** Every external link opens in a new tab with `rel="noopener noreferrer"` and an accessible name that says so; internal links stay in the tab.
- **AC-I4** The how-it-works page contains the exact link text "Official rip current forecast (National Weather Service)" and the lifeguard and flags sentence, and no wording that says the water is safe.
- **AC-I5** The resources page has all 9 groups and 73 items from `_structure`, each with a link and one line; every URL appears in `docs/`.
- **AC-I6** The guide shows 15 steps in the `_structure` order; each shows its "Check" line except the last; the env table has all nine variables and no values.
- **AC-I7** Code blocks in the guide are byte-for-byte the strings in the deck (no placeholder filling); the Copy button works, reports success and failure, and is 44 px high.
- **AC-I8** Every key referenced by `_structure` exists in `src/copy/pages.en.json` and the copy lint exits 0 on it.
- **AC-I9** The pages work offline after one visit (Pip's precache). **Amended 2026-12-16:** the JavaScript-off half is waived for this build, see section 9. Instead: each entry HTML has a `<noscript>` with `noscript.message`.
- **AC-I10** axe-core reports no violations on the three pages (Tess).

## 8. Open items

- **Remy:** build a small renderer that walks `_structure` and the keys (no HTML in strings; all `textContent`). Keep the "literal" rule for code and env keys. If a count in `_structure` and the keys disagree, fail the build.
- **Sable:** warning box, check box, code block, external-link icon, and the `<dl>` stack for the env table at narrow widths.
- **Pip:** precache the three pages and `offline.html`.
- **Penny:** `public/_headers` must allow the pages' own scripts only (`script-src 'self'`); no inline script is needed.
- **Ward:** please read the guide's security step and the env table once for accuracy against `docs/security/**`.
- Spanish is not written. These pages are long-form; plan the translation by section.

## 9. Decision: JavaScript off (AC-I9), 2026-12-16 (Wren; accepted by the lead 2026-12-16)

**Accepted for this build: the info pages need JavaScript.** Reasons:
- The forecast, the app's main job, cannot work without script (D-001: the browser calls Open-Meteo), so a no-script reader has no use for the app anyway.
- Pre-drawing about 500 strings into three HTML files needs a build step that renders the deck (Remy and Penny), which costs a deploy of work now for a rare case. Static HTML, not script, is the right long-term fix.
- The pages hold no safety information the forecast depends on, and the safety wording sits with every forecast.

Conditions: (1) every entry HTML (`index.html`, `how-it-works/`, `resources/`, `guide/`) has `<noscript>` with the key `noscript.message` ("Beach Day needs JavaScript to show the forecast. Turn it on and reload the page.", copied in at build time like `offline.html`), so the page is never blank without a reason; (2) revisit if the pages get real traffic or a reader reports it. Not met today, so QA should mark AC-I9 "JavaScript off" as a known gap, not a failure.

## Sources

- Apple Human Interface Guidelines: Writing, Layout, Accessibility (see `knowledge/ux-designer-apple-hig/docs/`).
- WCAG 2.2: 1.4.10 Reflow, 1.4.12 Text spacing, 2.4.7 Focus visible, 2.4.11 Focus not obscured, 2.5.8 Target size (minimum), 3.3.7 Redundant entry; `knowledge/ux-designer-apple-hig/docs/` notes on accessibility.
- `docs/architecture/auth.md` §14, `docs/03-architecture.md` §7, `docs/decisions.md` D-001 to D-007.
