# Auth screens (sign in, sign up, code, forgot and reset, Google, account sheet)

Owner: Sable. Build: Remy (`auth/index.html`, `src/ui/auth/**`, the Account sheet) on Juno's `src/auth/**` API. Flows, states, field rules and copy: Wren (`docs/design/ux/auth-flows.md`; this file gives them a look and never changes them). Security wording rule: a screen never reveals whether an account exists, and nothing sounds like a safety promise.

## 1. Where they appear

| Surface | Container | Notes |
|---|---|---|
| Account sheet (forecast, info pages) | `dialog.sheet` (`shell.md` §5): `.sheet__bar` (title + Close) then `.sheet__body` | bottom sheet on phones |
| Agents page, signed out | the same view inline in a `.card.auth-card`, no Close, a "Back to the forecast" link | `console.md` §8 |
| Landing pages `/auth/confirm`, `/auth/callback` | full page, `main.container` with a `.card.auth-card`, brand-only header | `§8` |
| Re-auth and two-step dialogs | `dialog.sheet` over the proposal | `console.md` §7 |

The view is identical in all four (same classes), so it is built once as a component and mounted in each container.

## 2. Continue with Google (our own HTML, Google's colours, self-hosted G)

```html
<button class="btn-google" type="button">
  <img class="btn-google__icon" src="/assets/google-g.svg" alt="" width="20" height="20">
  <span>Continue with Google</span>
</button>
```

(`src/ui/assets/google-g.svg`, imported through Vite so it is served from `/assets/`, never from a Google host: CSP stays `'self'`.)

| Item | Spec | Source |
|---|---|---|
| Label | exactly **Continue with Google** (one of Google's three allowed texts; translation is permitted, "Google" alone is not) | Google branding guidelines |
| Fill, stroke, text | `#FFFFFF`, 1 px `#747775` inside, `#1F1F1F` (Google's **light** theme). Tokens `--google-btn-bg`, `--google-btn-stroke`, `--google-btn-text` | Google, fetched 2026-12-15 |
| **Same theme in every mode** | The light button is used in dark mode too. Google says the standard-colour G "must ... appear on a white background" and I could not download the dark-theme asset to see how Google places the G in it, so I keep the compliant white button. It is also the most prominent option on a dark page (Google asks for at least equal prominence). If the lead wants Google's dark theme (`#131314`, stroke `#8E918F`, text `#E3E3E3`), swap the three tokens under `prefers-color-scheme: dark` and check Google's asset first | |
| HC and sunlight | stroke becomes `#1F1F1F` and 2 px (light and sun); in dark high contrast the stroke stays `#747775` (4.63:1 on black). Fill, text and the G never change | Google: "you can't change the size or color of the Google 'G' logo" |
| Logo | the standard-colour G, 20 px (`1.25rem`, scales with text size, aspect ratio kept), decorative (`alt=""`; the visible text is the accessible name) | |
| Padding | 12 px before the logo, 10 px between logo and text, 12 px after the text (Google's Android and web figures); the control is **44 px** tall at least, so the tap target already meets 2.5.8 | Google; our `--target-min` |
| Font | Google specifies Google Sans Medium 14/20. We do **not** load it (CSP `'self'`, and I did not verify the font's licence for self-hosting). We use the system stack at weight 500 and 16 px (`--text-callout`), which is larger than Google's 14 and scales with zoom (Wren's open question 5) | |
| Width and shape | full width of the form, same width as the Sign in button, capsule (`--radius-control` 22 px = half of 44, which is Google's "pill" shape) | auth-flows §4.4 |
| Order | first in the form, above the "or" divider (Google asks for at least equal prominence; it is the fastest path) | auth-flows §3 |

States:

| State | Look |
|---|---|
| Idle | white, stroke, G, label |
| Hover (≥ hover devices) | overlay of `#1F1F1F` at 8 % |
| Pressed | overlay at 12 % (the 8 % and 12 % overlays are the usual state layers; the Google page I fetched does not list state values, so treat them as mine and verify against Google's asset kit) |
| Focus | 3 px `--color-focus` ring, offset 2 px (4 px in HC and sun) |
| Opening | `aria-busy="true"`, label "Opening Google…" (Wren), cursor progress, still focusable; other controls keep working |
| Disabled | never shown (hide the button if Google sign-in is off) |
| Failed | the alert in §6 above the form, the button back to idle |
| Returned with Back from Google | reset to idle on `pageshow` (`persisted`), never stuck on "Opening…" |

Contrast: text 16.48:1; stroke against the card 4.53:1 (light), 3.89:1 (dark) (`contrast.md`).

## 3. The sign-in view (the base for all views)

```
 Sign in                                  [x Close]     (sheet bar)
 You don't need an account to see the forecast.          15 px secondary
 [ G  Continue with Google              ]                 .btn-google
 ───────────────── or ─────────────────                   .divider-or
 Email                                                     .field > label
 [                                      ]                  .input
 Password
 [                        ] [Show password]                .field__row: .input + .btn.btn--quiet
 Forgot password?                                           .link-action
 [            Sign in                   ]                  .btn.btn--primary.btn--block
 Create an account                                          .link-action
 (status line)                                              .auth-status role="status"
```

All in a `form.stack` (16 px gaps; 24 px above the divider and the submit). Vertical order (Wren's): heading, intro, Google, divider, fields, links, alert, submit, switch link, status.

| Element | Class and spec |
|---|---|
| Heading | `h2` in the sheet (22 px, in `.sheet__title`), `h1` (28 px) on full pages; focus lands here (`tabindex="-1"`, no ring) |
| Intro | `p.text-subhead.text-secondary` |
| Divider | `.divider-or`: two 1 px lines and the word "or" 15 px secondary |
| Field | `.field`: `.field__label` (16 px semibold, **always visible above**), `.input` (44 px, 17 px, radius 16, 1 px `--color-border-control` 4.51:1; 2 px in HC and sun), optional `.field__hint` (13 px secondary, linked with `aria-describedby`), `.field__error` |
| Email | `type="email"` `autocomplete="username"` (sign in, sign up) or `email` (forgot), `autocapitalize="none"`, `spellcheck="false"` |
| Password | `autocomplete="current-password"` or `new-password`; paste is never blocked; the **Show password** control is a real `.btn.btn--quiet` (44 px, `type="button"`, label "Show password" / "Hide password"; the label carries the state) in the tab order right after the field. On narrow widths the button wraps **under** the field rather than shrinking (the row is `flex-wrap`), never smaller than 44 × 44 |
| Links | `.link-action` (underlined `a` or `button.btn--quiet` styled as text, 44 px tall): "Forgot password?" under the password; "Create an account" / "Sign in instead" under the submit |
| Submit | `.btn.btn--primary.btn--block`; busy: `aria-disabled="true"`, label "Signing in…" (not `disabled`, focus stays) |
| Alert | one `.banner.banner--danger` (`role="alert"`, present in the DOM empty before it fills; icon `i-alert-octagon`), above the submit button; text never names which of email or password was wrong |
| Status | `p.auth-status[role="status"]`, one per view, 24 px min height so nothing jumps when text appears |

### Field states

| State | Look |
|---|---|
| Default | 1 px control border, card fill, text 17 px |
| Hover | no change (native input) |
| Focus | 3 px `--color-focus` ring outside the border, offset 2 px (no ring suppression) |
| Filled | same; autofill colours are left to the browser (check them in dark mode once: browsers recolour autofill, and `color-scheme: light dark` keeps them readable) |
| Error | `aria-invalid="true"`: danger border plus a 1 px inset danger shadow, and `.field__error` under it: `i-alert` icon 20 px + bold 15 px text in `--color-danger` (6.54:1 on the card; HC 8.10). `aria-describedby="<id>-hint <id>-error"`, focus moves to the first invalid field |
| Read-only | sunken fill |
| Disabled | not used (use `aria-disabled` on buttons only; inputs stay editable) |

Error text is never colour alone (icon, words, border). The border's danger colour is not needed to understand the error.

## 4. Sign up

Same view: heading "Create account" (Wren's key), Google first, divider, Email, New password (`autocomplete="new-password"`, hint "At least {min} characters. A password manager works here." as `.field__hint`, **no** confirm field, **Show password** only), submit "Create account", link "Sign in instead". When sign-up is closed (`SIGN_UP_OPEN` false) the link is not rendered and a closed notice (§6) appears when found out by trying.

## 5. Code entry ("Check your email")

```
 Check your email                         [x]
 If an account exists for {email}, we've sent a code…      (body, 17 px)
 Code
 [        123456        ]                                    .input.input--code  autocomplete="one-time-code"
 hint: Type the code from the email (13 px)
 [        Confirm code        ]                              .btn--primary.btn--block
 [ Send again ]  [ Use a different email ]                   .btn (outlined), 44 px, wrap
 timing line, "nothing arrived" line                         .text-subhead.text-secondary
```

- One single field (not one box per digit): paste and autofill work (3.3.8). 22 px text, 0.12 em letter spacing, centred, tabular figures, `inputmode="numeric"` only if the code is digits (Wren's note).
- **Send again** has a 60 s cooldown: `aria-disabled="true"`, visible label "Send again in a minute" (static text, **not** a ticking countdown, so nothing announces every second); on completion the label and one polite status change. No animation.
- Wrong or expired code: `.field__error` "That code didn't work" (Wren) under the field, focus stays on the field, same text whether or not an account exists.
- Reset variant: same view, the "Reset" body text, plus a **Back to sign in** `.link-action`.

## 6. Notices (alerts, closed, unavailable, offline)

All use `.banner` (icon + text + start edge), inside the form or card:

| Case | Variant, icon | Extra |
|---|---|---|
| Wrong credentials, unknown error, rate limited, Google failed or cancelled | `.banner--danger`, `i-alert-octagon` (cancelled: `.banner--info`, `i-info`) | `role="alert"`; the email stays, the password clears |
| Email not confirmed | `.banner--warn`, `i-alert` | with `.btn` "Send again" in `.banner__actions` |
| Offline | `.banner--info`, `i-wifi-off` | `role="alert"` |
| Sign-in unavailable (Supabase down) | `.banner--danger`, `i-alert-octagon`, title + body | `.btn` "Try again", `.link-action` "Back to the forecast"; on the Agents page this is the only content |
| Sign-ups closed | `.card` content: `h2`, text, `.btn.btn--primary.btn--block` "Sign in instead", `.btn.btn--block` "Back to the forecast" | no mention of any email |
| Session expired | `.banner--warn`, `i-alert`, title + body above the sign-in view | `role="alert"` |

## 7. Forgot password and new password

- **Forgot**: heading, intro, Email (`autocomplete="email"`), submit "Send code" (Wren's key `auth.action.sendLink`), `.link-action` "Back to sign in". After submit the §5 view appears (reset text), whatever the answer.
- **New password** (after a good code, or after the link): heading, one New password field with **Show password**, hint with `{min}`, submit "Save new password". Errors under the field (`passwordShort`, `passwordWeak`, `passwordSame`). Done states are §8 cards.

## 8. Landing pages (`/auth/confirm`, `/auth/callback`)

Full pages with the brand-only header. `main.container` holds one `.card.auth-card` (max 26 rem, centred, 24 px padding) with the `h1` (28 px, focus on load), one or two paragraphs and block buttons. No glass in the card.

| Page state | Content |
|---|---|
| Ready to verify (`type=email` or `recovery`) | `h1`, body, `.btn.btn--primary.btn--block` "Continue". Nothing is verified before the tap |
| Verifying / finishing Google | the card with 3 `.skeleton` lines and `.auth-status` text ("Finishing sign-in", polite); 10 s at most |
| Confirmed / password changed | `h1`, text, `.btn.btn--primary.btn--block` "Sign in" and `.btn.btn--block` "Back to the forecast" |
| Link used or expired | `h1`, text, **Get a new link** (`.btn.btn--primary.btn--block`), **Back to sign in** and **Back to the forecast** (`.btn.btn--block`) |
| Other app or browser (Google only) | `h1`, text, **Sign in** and **Back to the forecast** |
| Unavailable | the §6 unavailable notice, Try again |

The `token_hash` and `code` are removed from the address bar once handled (Juno), so a reload never replays them.

## 9. Account sheet

| View | Content |
|---|---|
| Signed out | the §3 sign-in view, plus links to create account |
| Signed in | `.sheet__body` with: "Signed in as" + the email (17 px, `overflow-wrap: anywhere`), optional `.link-action` "Open the Agents page" (only for `super_admin`; a convenience, not security), `.btn.btn--block` "Sign out", `.btn.btn--block` "Sign out everywhere" and a 13 px secondary hint under it ("Signs you out on every device.") |
| Signing out | the pressed button reads "Signing out…" and is `aria-disabled`; status line announces the result |

Sheet states: closed (not in the DOM flow) · open (`showModal()`, focus on the heading) · busy (status line only) · error (alert). Close is a 44 px `.btn--icon.btn--quiet` (`i-close`, `aria-label="Close"`) in `.sheet__bar`. Esc closes. The sheet bar is the only glass inside (a sticky bar over a scrolling body, so it has something to blur); the form itself sits on the solid `--color-surface-raised`.

## 10. Blocked console screens

Not authorised, signed out and checking are in `console.md` §8; they reuse `.card.auth-card`, `h1`, block buttons and skeletons from here.

## 11. Acceptance (for Tess)

- Google button: exact label, `alt=""` on the G, at least 44 px tall, same width as the submit button, `#FFFFFF` fill and `#1F1F1F` text in light, dark, HC and sun.
- Every field has a visible label; no placeholder is the only label; `autocomplete` as in auth-flows §3; paste works.
- Errors: text + icon + border; `aria-invalid`, `aria-describedby`; one `role="alert"` and one `role="status"` per view, present before they fill.
- Resend shows static text during the cooldown (no per-second announcements).
- 320 px and 200 % zoom: Show password wraps under the field; nothing is cut; Spanish at +30 % fits.
- axe clean in all four modes; focus order as listed in auth-flows §4.
