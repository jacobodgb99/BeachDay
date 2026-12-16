# Agent Console (`/console/`)

Owner: Sable. Build: Otto (`console/index.html`, `src/console/**`) on the shared `src/ui/tokens.css`. Auth states and copy: Wren (`docs/design/ux/auth-flows.md` §4.7 to 4.9, console copy to come). Contracts: `src/types/console.ts`, `docs/04-agent-console.md`. Security rules that shape the visuals: render **every** string from the API, the model or the repo with `textContent` (agent names, personalities, chat text, job events, file paths, diff lines); no inline style attributes; nothing from the console goes into storage (doc 04 §5.6).

The console is a work tool for one person (the lead), on a phone or a laptop. Same material rules as the forecast: content on solid surfaces; glass only for the header, the composer and the Approve bar.

## 1. Screens and layout

| Screen | Contents | Layout |
|---|---|---|
| **Agents** | `h1` "Agents", one `.agent-card` per agent (13 today) | `.agent-grid`: 1 column on phones, 2 from about 40 rem, 3 from about 60 rem (auto-fill, min 18 rem) |
| **Agent work area** (chat and jobs) | `.view-head` with a Back button and the agent name, the conversation `.thread`, any job cards, the `.composer` | phones: replaces the list (Back returns, a visible Back is mandatory in the installed app). ≥ 64 rem: `.console-layout` shows the list as a 20 rem sticky `.console-sidebar` and the work area at its right |
| **Proposal review** | summary card, flags, one `.diff` per file, `.action-bar` | full width of the work area; the bar sticks to the bottom |
| **Blocked** (signed out, not authorised, sign-in unavailable, session expired) | one centred `.card.auth-card` | see `auth.md` §10: nothing from the console is shown before `/api/agents` answers 200 |

Container: `.container.container--wide` (64 rem). Header, footer and skip link as in `shell.md`. `aria-current="page"` on the "Agents" nav link.

## 2. Agent card (`li > article.card.agent-card`)

```html
<li><article class="card agent-card" aria-labelledby="agent-ellis">
  <header class="agent-card__head"><h3 id="agent-ellis" class="agent-card__name">software-architect</h3><span class="agent-card__persona">Ellis</span></header>
  <div class="agent-card__badges"> <span class="chip chip--mono">opus · claude-opus-5-5</span> <span class="chip">effort: high</span> </div>
  <p class="agent-card__personality">Calm, rigorous, …(plain-text excerpt of the Personality section)</p>
  <details class="agent-card__knowledge"><summary>Knowledge (7 files)</summary><ul class="agent-card__files"><li class="text-mono">knowledge/software-architect/docs/…</li></ul></details>
  <div class="agent-card__actions"><button class="btn btn--primary btn--block" type="button">Chat with Ellis</button></div>
</article></li>
```

| Part | Spec |
|---|---|
| Card | `.card`, flex column, 12 px gap; actions pinned to the bottom (`margin-block-start: auto`) so cards in a row align |
| Name | `h3` 17 px bold. The agent's `name` field (file name style); persona (the first name, "Ellis") 15 px secondary beside it, wraps below on narrow cards |
| Badges | `.chip` 28 px tall, 13 px semibold: model alias and the **actual model ID** (mono, wraps with `overflow-wrap: anywhere`), effort if set. The words carry the meaning; no colour coding of models |
| Personality | 15 px secondary, full excerpt, **no line clamp** (text would be hidden from zoom users) |
| Knowledge | native `<details>`; `summary` is a 44 px target, 15 px semibold, native marker kept; the list is 13 px mono paths, wrapped. Closed by default |
| Chat button | `.btn.btn--primary.btn--block` (44 px), label "Chat with {persona}" (Wren) |

States: default · hover (≥ hover devices: the Chat button hovers; the card itself is not a link) · focus (ring on button, summary) · pressed (button `scale(.98)`) · **selected** (the agent in the open work area, on wide screens: 3 px accent border plus the Chat button reads "Open" with `aria-current="true"`) · loading (3 `.skeleton` cards: 20 px name line, two 16 px lines, 44 px button block; `role="status"` "Loading agents") · empty (agents list empty: `.card` "No agents found", should not happen) · error (`.banner--danger` and `.btn` "Try again", code only, never the raw server text).

## 3. Chat thread

```html
<ol class="thread" aria-label="Conversation with Ellis">
  <li class="msg msg--user"><span class="msg__author">You</span><div class="msg__body">…</div></li>
  <li class="msg msg--streaming" aria-busy="true"><span class="msg__author">Ellis</span><div class="msg__body">…</div><p class="msg__status">Writing…</p></li>
</ol>
<div class="sr-only" role="status" aria-live="polite"> …"Ellis replied" when a message is complete… </div>
```

| Part | Spec |
|---|---|
| `.msg` (agent) | solid `--color-surface`, 1 px divider, radius 20 px, 12 × 16 px padding, max 36 rem, aligned **start** |
| `.msg--user` | `--color-accent` fill, `--color-text-on-accent` text (6.35:1 L, 5.52 D, 8.80 HC L, 13.55 HC D), aligned **end**. Position and the "You" label carry the author; colour is the third cue |
| `.msg__author` | 13 px bold, above the text |
| `.msg__body` | 17 px, `white-space: pre-wrap`, `overflow-wrap: anywhere`. Inline `code` on sunken with 1 px divider. Text only: if Markdown is rendered later, build DOM nodes, never `innerHTML` |
| Streaming (`.msg--streaming`) | a block caret (`::after`, 0.5 em × 1 em) blinks at 1 s steps while text arrives; **reduced motion: the caret is static**, and the visible `.msg__status` "Writing…" is the real signal. Append tokens into one text node; do not re-render the whole thread. `aria-busy="true"` on the message, **no** live region on the thread, so a screen reader does not read every token. When the stream ends, remove `--streaming` and `aria-busy` and update the single polite status line once (4.1.3) |
| Error (`.msg--error`) | agent message with a 6 px danger edge, danger-tinted fill, `i-alert-octagon` icon and a plain sentence ("The agent is unavailable. Try again."), a `.btn` "Try again" under it. Codes `agent_busy`, `agent_failed` map to Wren's copy |
| Refusal | `.msg--error` variant with the sentence "The agent declined this request" (Wren) and no Retry |
| Empty thread | `.card` with the persona's one-line intro and example prompts as `.btn` chips (44 px) |
| Scroll | thread grows with the page; the page scrolls (no inner scroll box, so zoom and focus work). New content keeps the composer visible; an "Jump to latest" `.btn` appears only if the user scrolled up |

Contrast: all message text is `--color-text` on `--color-surface` (16.1:1 and up) or on-accent on accent (above).

## 4. Composer (glass, sticky)

```html
<form class="composer glass" aria-label="Message">
  <label class="sr-only" for="msg">Message to Ellis</label>
  <textarea id="msg" class="textarea" rows="1" maxlength="8000" placeholder="Message Ellis"></textarea>
  <button class="btn btn--primary btn--icon" type="submit" aria-label="Send"><svg class="icon" aria-hidden="true"><use href="/assets/icons.svg#i-send"/></svg></button>
</form>
```

- Sticky to the bottom of the work area with `env(safe-area-inset-bottom)` padding; glass (controls layer), so the thread passes under it. Textarea is solid (`--color-surface`, 3:1 border), 44 px minimum height, grows to 10 rem.
- Send is 44 × 44. While a stream is running it becomes **Stop**: `i-close`, `aria-label="Stop"`, still a button in the same place.
- A second action "Ask for a code change" starts a job with the text as the instruction: `.btn` (outlined) placed in the composer row under the textarea on narrow screens (full width), beside Send from 40 rem. Wren names it.
- Over-limit hint: `.field__hint` "7,950 of 8,000" shown only above 90 % of the limit, `role="status"`.
- Enter sends only with Cmd or Ctrl; plain Enter inserts a newline (mobile keyboards).
- Disabled while busy: `aria-disabled="true"` (not `disabled`), text secondary on sunken (6.87:1).
- Focus: the focused textarea is never hidden by the keyboard or the composer (`scroll-padding-block-end` 9 rem is set on `html` by the `:has(.composer)` rule).

## 5. Job progress (`article.card.job` inside the thread)

A change job is a card in the conversation, not a separate screen.

```html
<article class="card" aria-labelledby="job-title">
  <div class="cluster cluster--between"><h3 id="job-title" class="card__title mb-0">Change job</h3><span class="chip"><svg class="icon icon--sm" …i-spinner/> Running</span></div>
  <ol class="steps"> <li class="step step--done"><svg class="icon step__icon" …i-check-circle/><span class="step__text">Read src/score/score.ts</span><span class="step__state">Done</span></li> <li class="step step--running">…</li> </ol>
  <div class="banner__actions"> <button class="btn btn--danger" type="button">Cancel job</button> </div>
</article>
```

| Job state (`JobState`) | Chip (icon + word) | Step list | Actions |
|---|---|---|---|
| `queued` | `i-circle` "Queued" | one `.step` "Waiting to start" | Cancel |
| `running` | `i-spinner` "Running" (the chip icon is static; only the newest step's icon rotates, 1.2 s, **static under reduced motion**; the word remains) | each `JobEvent` is a `.step--done` line with `i-check-circle` (13 px mono time optional); the newest has `.step--running` | Cancel |
| `done` with a proposal | `i-check-circle` "Done" | events as done | **Review the change** (`.btn.btn--primary`) |
| `done` without a proposal | `i-check-circle` "Done" | events | text "The agent proposed no change" |
| `needs_continue` | `i-alert` "Needs more time" | events | **Continue** (`.btn.btn--primary`), Cancel |
| `failed` | `i-x-circle` "Failed", a `.banner--danger` with the plain reason (`agent_failed`, `budget_exhausted`, `proposal_invalid` → Wren's words) | events, last step `.step--failed` | Try again |
| `cancelled` | `i-x-circle` "Cancelled" | events | Start again |

- Event text is untrusted: `textContent`, wrapped (`overflow-wrap: anywhere`). Show at most the last 8 events with a "Show all (23)" `.btn--quiet` (44 px).
- Polling is silent. A polite status announces **state changes only** ("Running", "Done"), not each event. No progress bar (the total is unknown); no spinner wall.
- Elapsed time in the meta row as text ("2 min"), not animated.

## 6. Proposal review

Order: **summary card**, **flags**, **files** (one `.diff` each), **action bar**.

**Summary card** (`.card.stack.stack--tight`): `h2` "Proposed change" (22 px); the agent's summary (17 px, text); a `.cluster` of chips: "3 files" · "base 4f2a9c1" (mono) · "+42 −7". Under it two status banners:

| Banner | Variant | When |
|---|---|---|
| "Touches sensitive APIs: none" | `.banner--info`, `i-check-circle` | `redFlags` is empty. The word "none" is shown, not only a tick |
| "Touches sensitive APIs" + a list of `path · kind` in mono | `.banner--warn`, `i-alert` | any `RedFlag`; the Approve confirmation repeats each one (doc 04 §5.4). Never blocking |
| "Netlify will redeploy production" | `.banner--info`, `i-info` | always, with the credit estimate in the same line (Wren) |
| "Commits are switched off" | `.banner--warn`, `i-lock` | `403 commits_disabled` or not production: the Approve button is `aria-disabled` and the reason is this visible sentence |

**File diff** (`.diff`, content layer):

```html
<section class="diff" aria-labelledby="f1">
  <header class="diff__head"><h3 id="f1" class="diff__path">src/score/score.ts</h3><span class="chip">Update</span><span class="diff__stat">+12 −3<span class="sr-only"> (12 lines added, 3 removed)</span></span></header>
  <table class="diff__table"><caption class="sr-only">Changes to src/score/score.ts</caption>
    <thead class="sr-only"><tr><th>Line</th><th>Change</th><th>Code</th></tr></thead>
    <tbody>
      <tr class="diff-line diff-line--hunk"><td class="diff-line__no"></td><td class="diff-line__mark"></td><td class="diff-line__code">@@ -10,6 +10,9 @@ export function scoreHour</td></tr>
      <tr class="diff-line"><td class="diff-line__no" aria-hidden="true">10</td><td class="diff-line__mark"><span class="sr-only">Unchanged line</span></td><td class="diff-line__code">const W = …</td></tr>
      <tr class="diff-line diff-line--remove"><td class="diff-line__no" aria-hidden="true">11</td><td class="diff-line__mark"><span aria-hidden="true">−</span><span class="sr-only">Removed line</span></td><td class="diff-line__code">old code</td></tr>
      <tr class="diff-line diff-line--add"><td class="diff-line__no" aria-hidden="true">11</td><td class="diff-line__mark"><span aria-hidden="true">+</span><span class="sr-only">Added line</span></td><td class="diff-line__code">new code</td></tr>
  </tbody></table>
</section>
```

The table wraps long lines, so there is no scroll wrapper and nothing scrolls sideways at 320 px.

| Part | Spec |
|---|---|
| Container | `.diff`: solid card surface, 1 px divider, `--radius-md`, overflow hidden |
| Head | sunken fill, path in 13 px mono semibold (wraps anywhere), action chip (**Create**, **Update**, **Delete**: the word, never colour), stat "+12 −3" in mono, `margin-inline-start: auto` |
| Code | 14 px mono, line height 1.5, `white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 2` so long lines wrap and the page never scrolls sideways (reflow 1.4.10) |
| Line number column | 52 px, right aligned, 13 to 14 px, `--color-text-secondary`, `user-select: none`. One column: new line number for added and context lines, old number for removed lines |
| Mark column | 28 px, centred, bold `+` or `−` (the true minus sign U+2212) in `--color-text`, **plus** a visually hidden word ("Added line", "Removed line", "Unchanged line") |
| **Added line** `.diff-line--add` | tint `--diff-add-bg`, **solid** 4 px start edge `--diff-add-edge` (6 px in HC and sun), glyph `+` |
| **Removed line** `.diff-line--remove` | tint `--diff-remove-bg`, **dashed** 4 px start edge `--diff-remove-edge`, glyph `−` |
| Context `.diff-line` | card surface, transparent edge |
| Hunk header `.diff-line--hunk` | sunken fill, italic secondary text, no glyph |
| High contrast and sunlight | tints become the page colour; the edge (solid versus dashed) and the glyph carry the meaning with 8:1 or better |
| Greyscale test | solid versus dashed bar plus `+` versus `−` must still tell added from removed |

Contrast of every diff pair is in `contrast.md` (text 14 to 21:1, line numbers 6.7 to 15:1, edges 4.75 to 11:1).

File states: **create** (all lines added; head chip "Create"), **update** (hunks with 3 lines of context; skipped runs show a hunk row `… 24 unchanged lines` with a `.btn--quiet` "Show" in the code cell), **delete** (all lines removed; chip "Delete"), **large** (first 200 lines then `.diff-note` "Showing 200 of 1,240 lines" with a `.btn` "Show all"; render in chunks so the page stays responsive), **binary or too big** (`.diff-note` only, "Not shown"; the allow-list normally refuses these). Text in `.diff-note` is 15 px secondary.

Keyboard and screen readers: the table is the structure (header row hidden visually but present); each file is a `section` with an `h3`, so rotor navigation jumps file by file. The table is not focusable (no scroll container). Search-in-page works because the text is real text.

## 7. Approve and Reject bar (`.action-bar.glass`, sticky)

```html
<div class="action-bar glass" role="group" aria-label="Decision">
  <button class="btn btn--primary" type="button">Approve &amp; deploy</button>
  <button class="btn btn--danger" type="button">Reject</button>
  <button class="btn" type="button">Ask agent to revise</button>
</div>
```

- Sticks to the bottom of the work area; `padding-block-end` adds the home-indicator inset; glass (controls only). The diffs scroll under it; `html:has(.action-bar)` gives bottom scroll padding so the last line is reachable and a focused control is never hidden (2.4.11).
- **Approve is a full-width first row on phones**, Reject and Revise share the second row, 8 px gap. Approve is therefore not adjacent to Reject, which lowers the chance of a mis-tap on a destructive pair. From 40 rem: one row, Approve is the widest.
- Approve is the only filled button (accent). Reject is outlined danger (`--color-danger` text and border, 6.54:1 on the card; with HC 8.10). Colour is not the only cue: the words, and Reject's outline.

States of the bar:

| State | Look |
|---|---|
| Pending (default) | as above |
| Hover, focus, pressed | per `.btn` (focus ring 3 px, 4 px in HC and sun) |
| Disabled (commits off, not production, not pending, credits low) | the button is `aria-disabled="true"` (sunken fill, secondary text, 6.87:1), stays in the tab order, and the reason is visible text in a banner above the diffs |
| Approving | Approve text "Approving…", `aria-busy="true"`, the other two `aria-disabled="true"`; a polite status "Approving" |
| Committed | the bar is replaced by a `.banner--info` with `i-check-circle`: "Committed {sha7}" (link to `commitUrl`, underlined) and a `.steps` list: "Waiting for deploy" (running) then "Live" (done) as `version.json` catches up |
| Rejected | `.banner--info` "Rejected", the bar is removed, a `.btn` "Ask agent to revise" remains |
| Stale (`409 proposal_changed`, `proposal_stale`) | `.banner--warn` "This change moved. Reload to review it again" with a `.btn` "Reload"; Approve is `aria-disabled` until reloaded |
| Error after the claim (`502 commit_failed`) | `.banner--danger` with the plain sentence and Try again is **not** offered automatically (Approve is never retried for the person) |

**Approve confirmation** (`dialog.sheet`, opened by the Approve button; it names the files): title 22 px "Approve and deploy?" (Wren), list of files each as `.chip` action word + mono path, the flags in mono (if any), the credit estimate line, then two buttons in this DOM order: **Cancel** (`.btn`) first, **Approve & deploy** (`.btn.btn--primary`) second. Initial focus is on the dialog heading (`tabindex="-1"`), never on Approve. Esc and Cancel close and return focus to the bar's Approve button. On phones it rises from the bottom as a sheet.

**Re-auth dialog** (`401 reauth_required`): `dialog.sheet` titled "Confirm it's you"; body is the sign-in view of `auth.md` §3 (Continue with Google, email, password) **without** the sheet intro, plus a Cancel `.btn`. The proposal and diff stay on the page behind the backdrop; after success the confirmation above opens. **Two-step dialog** (`401 mfa_required`, only if the lead turns MFA on): `dialog.sheet` with one code field (`.input.input--code`, `autocomplete="one-time-code"`, paste allowed), Confirm code, Cancel; set-up screens are not designed (waits on L2).

## 8. Blocked and unavailable states

| State | Component |
|---|---|
| Checking (page just loaded) | `.card.auth-card` with 3 `.skeleton` lines, `role="status"` "Checking" |
| Signed out (401 or no session) | the sign-in view inline, `auth.md` §3, no Close button, "Back to the forecast" link |
| Not authorised (403) | `.card.auth-card`, `h1`, one paragraph, `.btn.btn--block` "Back to the forecast" and `.btn.btn--block` "Sign out". **No agent list, no role, no hint** of what is behind |
| Session expired | `.banner--warn` `i-alert` panel above the sign-in view; an unsent draft stays in memory |
| Sign-in unavailable (503, offline) | `.banner--danger` (or info for plain offline) with Try again; nothing from the console |

## 9. Console acceptance (for Tess)

- The Agents page renders nothing from the console until `/api/agents` returns 200; not-authorised shows only the card above.
- Each diff line has a visible glyph and a hidden word; a greyscale screenshot still separates added from removed; in `forced-colors` the dashed edge remains.
- Chat: while streaming, `aria-busy="true"` and no live region reads tokens; one status line announces completion.
- Approve is never the initial focus of its confirmation; Approve and Reject are not in the same row on a 360 px phone.
- 360 px: no horizontal scroll anywhere (long paths and code wrap); 200 % zoom works.
- axe clean in light, dark, HC and sunlight; the bars are opaque in HC and reduced transparency.
