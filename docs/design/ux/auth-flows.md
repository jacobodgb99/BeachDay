# Auth flows, states and copy

Owner: Wren (UX). Visuals: Sable (not started). Build: Remy (screens), Otto (console states), supabase-auth-engineer (`src/auth/**`). Tests: Tess.
Status: **design only**, written 2026-12-11, fix round 2026-12-15 after Ward's review (`docs/security/reviews/2026-12-11-supabase-auth-design.md`, D7 to D9). It describes the Supabase Auth design of D-007 (**Accepted 2026-12-14**; see `docs/decisions.md` and `docs/architecture/auth.md`). Nothing here changes the app until the build phase starts. The lead's questions stay open: MFA (L2), sign-up on or off (L4) and the password length (section 9).
Copy: every string below is a key in `knowledge/ux-designer-apple-hig/examples/02-copy-deck-lint/copy.auth.en.json` (English, with character budgets) and `copy.auth.es.json` (Spanish draft). `src/ui/strings.ts` is not touched in this phase. Remy merges the keys in the build phase.

## 1. The short version

1. **The forecast never needs an account.** Sign-in sits behind one toolbar button ("Account") and in front of the Agents page. Apple's HIG: "Delay sign-in for as long as possible." ([Managing accounts](https://developer.apple.com/design/human-interface-guidelines/managing-accounts)).
2. **Three ways in, one screen:** Continue with Google, or email and password, or Create account. Forgot password is one tap from the password field.
3. **Never reveal whether an account exists.** Sign-in, sign-up and reset say the same thing either way ([OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)).
4. **Paste and password managers always work** (WCAG 2.2 SC 3.3.8). Google sign-in is the alternative to remembering a password.
5. **Auth problems never break the forecast.** If sign-in is down, the forecast app does not change and shows no banner. Only the Agents page needs sign-in, and it fails closed.
6. **Every screen has a way out.** In the installed app there is no browser Back button, so every sheet has Close and every landing page has "Back to the forecast".
7. **Nothing on an auth screen sounds like a safety promise.** The safety rules of the forecast (D-002) are unchanged: no "safe", the NWS link and the flags line stay where they are. "Your account is safe" is banned by the lint too.

## 2. Where auth lives

| Surface | What it is | Opens from |
|---|---|---|
| **Account button** | Icon button with the accessible name "Account", top trailing corner of Today, Week and Beaches. 44 × 44 px. Not a tab (HIG: tab bars are for sections, not actions) | Always visible |
| **Account sheet** | A `<dialog>` sheet, same pattern as the beach picker. Holds every auth view: sign in, create account, forgot password, check your email, and the signed-in view | Account button |
| **Agents page** (`/console/`) | Full page. When signed out it shows the same sign-in view inline (no Close button; "Back to the forecast" link instead) | Direct link, or "Open the Agents page" in the Account sheet |
| **Landing pages** | Full pages, the two canonical routes from `docs/architecture/auth.md` §7: `/auth/callback` (the return from Google only) and `/auth/confirm?token_hash=…&type=email` or `type=recovery` (every email link; `type=recovery` shows the new-password form) | Google, and the link in an email |

The **primary** way to finish sign-up or a reset is the **code** from the email, typed on the screen the person is already on. It needs no route and works in any app. The link is the fallback.

The signed-in view of the Account sheet shows the email, the optional **Open the Agents page** link, **Sign out** and **Sign out everywhere**. The Agents link is a convenience only. It may appear only when the person's own `profiles` row says `super_admin` (readable under RLS). Every `/api/*` call is checked on the server regardless, so hiding the link is not security.

Words: the interface says **sign in** and **sign out**, never "log in" (Apple's HIG uses "sign in"; the lint enforces one vocabulary). The brief's "log in" and "log out" mean the same thing.

## 3. Rules for every auth screen

**Form anatomy**
- A real `<form>`, a real submit button, Enter submits. Visible label above every field. No placeholder-as-label. Fields are at least 44 px tall, body text 17 px.
- Order inside a sheet or page: heading, optional intro, Google button, "or" divider, fields, links, submit, switch link. The Google button comes first: it is the fastest path for most people and Google asks that it be "displayed at least as prominently as other third party sign-in options".
- One column, thumb-zone actions, fields scroll above the on-screen keyboard. Focused fields are never hidden by a sticky bar (WCAG 2.4.11).

**Fields and autofill**

| Field | `type` | `autocomplete` | Notes |
|---|---|---|---|
| Email (sign in, create account) | `email` | `username` | web.dev: "For email inputs use `autocomplete="username"`, since `username` is recognized by password managers in modern browsers" ([source](https://web.dev/articles/sign-in-form-best-practices)). Also `autocapitalize="none"`, `spellcheck="false"`, `inputmode="email"` |
| Email (forgot password) | `email` | `email` | No password on this form, so `email` ("Email address", [HTML spec](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#autofill-field-name)) |
| Password (sign in) | `password` | `current-password` | |
| New password (create account, set new password) | `password` | `new-password` | Hint under the field: `auth.hint.passwordLength` |
| Code (check your email) | `text` | `one-time-code` | HTML spec: "One-time code used for verifying user identity". One single field, not one box per digit, so paste and autofill work (SC 3.3.8). `inputmode="numeric"` if the code is digits only (length and format: to verify in the dashboard). Hint: `auth.checkEmail.codeHint` |

The brief asked for `email` on every email field. This design uses `username` where a password is also on the form, because that is what web.dev recommends for password managers. To verify on iOS Passwords, Chrome and one third-party manager (Tess).

**3.3.8 Accessible authentication**
- No `autocomplete="off"`, no paste blocking, no `onpaste` handlers, no character-by-character inputs.
- No CAPTCHA puzzle. If the lead later turns on CAPTCHA for sign-up (Supabase supports hCaptcha and Cloudflare Turnstile, [source](https://supabase.com/docs/guides/auth/auth-captcha)), it must pass SC 3.3.8 without a puzzle that has no alternative. Which provider modes qualify: to verify before it is switched on.
- "Continue with Google" is the **Alternative** the criterion allows; paste and password managers are the **Mechanism** ([Understanding 3.3.8](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html)).
- Passwords: length rule only, no "must contain a symbol" rules (OWASP: "There should be no password composition rules limiting the type of characters permitted."). The minimum is a Supabase setting; the hint shows it as `{min}`. The proposal is **15** (`docs/architecture/auth.md` §6; the lead may overrule): Supabase says "Anything less than 8 characters is not recommended" ([source](https://supabase.com/docs/guides/auth/password-security)) and OWASP says under 15 without MFA is weak. With 15 the hint reads "At least 15 characters. A password manager works here.", which is why paste and password managers matter even more.

**Show password.** A text button inside the field row, `type="button"`, 44 × 44 px minimum, label "Show password" and then "Hide password" (the label carries the state; no `aria-pressed`). It is in the tab order right after the field. The field starts hidden. There is no second "confirm password" field: the toggle replaces it, which means one input less to remember or retype (WCAG 3.3.7 redundant entry, same spirit).

**Errors** (WCAG 3.3.1, 4.1.3)
- Validate on submit, then on input once the first submit has failed. Not on blur.
- Field error: text under the field with an error icon (never colour alone), `aria-invalid="true"`, and `aria-describedby="<field>-hint <field>-error"`. Focus goes to the first invalid field.
- Server error: one `role="alert"` region above the submit button, present in the DOM before it fills. Focus stays on the button. The text never says which of email or password was wrong.
- Status (`role="status"`, polite): "Signing in…", "Sent again.", "You're signed out." One persistent status region per view. Status never moves focus. Don't announce a countdown every second.
- The submit button keeps its place while busy: `aria-disabled="true"` and the busy status text, not `disabled`, so keyboard focus is not lost.

**Redundant entry (3.3.7).** The email the person typed is kept in memory while they move between sign in, create account, forgot password and check your email. The password is never kept.

**Sheets and focus.** The Account sheet is a `<dialog>` opened with `showModal()`. On open, focus goes to the heading (`tabindex="-1"`), not to a field, so the keyboard does not pop up by itself. When the view changes inside the sheet (sign in to create account, form to check-your-email), focus moves to the new heading. Esc and Close dismiss it and focus returns to the Account button. Full pages move focus to the `<h1>` on load. Every state sets its own `document.title` ("Sign in · Beach Day").

**Never at launch.** No auth alert, banner or sheet appears when the app starts. A refresh that fails because the network is down does not sign anyone out.

## 4. Flows

Reading the tables: **Announce** is what a screen reader hears without moving focus. "Focus order" lists the Tab order after the heading. Keys come from `copy.auth.en.json`. Where a key is `action.tryAgain` it is the existing key "Try again" in the forecast deck.

### 4.1 Sign in (email and password)

```
+----------------------------------+
| Sign in                  [Close] |
| You don't need an account to see |
| the forecast.                    |
|  [G  Continue with Google     ]  |
|            or                    |
| Email                            |
| [                              ] |
| Password                         |
| [                  ][Show password]
| Forgot password?                 |
|  [          Sign in           ]  |
|  Create an account               |
+----------------------------------+
```

| State | Trigger | Shows | Announce | Next |
|---|---|---|---|---|
| Idle | Sheet opens | Form above | none | Fill in, submit |
| Field error | Submit with empty or malformed email, or empty password | Error under the field, focus on it | none (focus moves, the field reads its error) | Fix and submit |
| Submitting | Valid submit | Button text `auth.status.signingIn`, button `aria-disabled` | status | wait |
| Success | Tokens received | Sheet closes, focus returns to Account button | status: `auth.account.signedInAs` | on the Agents page: the console loads |
| Wrong credentials | `invalid_credentials` | Alert: `auth.error.signInFailed`. Email stays, password is cleared | alert | Retry, or Forgot password |
| Email not confirmed | `email_not_confirmed` | Alert: `auth.error.emailNotConfirmed` and a **Send again** button | alert | Send again, then 4.2 check your email |
| Rate limited | `over_request_rate_limit` | Alert: `auth.error.rateLimited` | alert | Wait, retry |
| Offline | `navigator.onLine` is false | Alert: `auth.error.offline` | alert | Reconnect, retry |
| Unavailable | Network error, 5xx, `request_timeout`, `unexpected_failure` while online | Alert `auth.unavailable.title` + `auth.unavailable.body`, button `action.tryAgain` | alert | See 4.8 |
| Unknown error | Anything else | Alert: `auth.error.unknown` | alert | Retry |

Focus order: Close, Continue with Google, Email, Password, Show password, Forgot password?, Sign in, Create an account.
Keys: `auth.signIn.title`, `auth.account.signedOutIntro`, `auth.google.button`, `auth.divider.or`, `auth.field.email`, `auth.field.password`, `auth.field.showPassword`, `auth.field.hidePassword`, `auth.action.forgotPassword`, `auth.action.signIn`, `auth.action.createInstead`, `auth.close`.

The "email not confirmed" message does reveal that an account exists for that email, but only if Supabase checks the password first. Whether it does: to verify (Supabase documents the code but not the order). If it does not, show `auth.error.signInFailed` for this case too and drop the Send again button.

### 4.2 Create account (sign up) and check your email

State of the form: same layout as 4.1 with heading `auth.signUp.title`, fields Email and New password (with `auth.hint.passwordLength` under it), submit `auth.action.createAccount`, switch link `auth.action.signInInstead`. No name field, no confirm-password field.

| State | Trigger | Shows | Announce | Next |
|---|---|---|---|---|
| Idle, field error, rate limited, offline, unavailable | As in 4.1 | As in 4.1 | As in 4.1 | |
| Password too weak | `weak_password` | Field error under the password: `auth.error.passwordShort` if shorter than `{min}`, else `auth.error.passwordWeak` | none (focus on field) | Fix |
| Submitting | Valid submit | Button text `auth.status.creating` | status | wait |
| **Check your email** | Any answer that is not an error above, **including an email that already has an account** | Same screen every time (below) | status: heading read on focus | Type the code from the email |
| Sign-ups closed | `signup_disabled` | See "When sign-up is closed" below | alert | Sign in |

The **Check your email** view (4.5 uses it too, with the reset text):

| Element | Sign-up text | Reset text |
|---|---|---|
| Heading | `auth.checkEmail.title` | `auth.checkEmail.title` |
| Body | `auth.checkEmail.signUp` (with `{email}`) | `auth.checkEmail.reset` (with `{email}`) |
| Code field | Label `auth.field.code`, hint `auth.checkEmail.codeHint`, button `auth.action.confirmCode` | same |
| Lines under it | `auth.checkEmail.timing`, then `auth.checkEmail.nothing` | `auth.checkEmail.timing` |
| Buttons | **Send again** (`auth.action.sendAgain`), **Use a different email** (`auth.action.useOtherEmail`), Close | same, plus **Back to sign in** |

What the code does: for sign-up, a good code confirms the address and signs the person in right there (sheet closes; focus returns to Account; status `auth.account.signedInAs`; on the Agents page the console loads). For a reset, a good code opens the set-new-password form in the same sheet (4.5). A wrong or expired code shows `auth.error.codeInvalid` under the field, focus stays on the field, and Send again is offered. The email's link is the fallback and lands on `/auth/confirm` (4.3, 4.5).

Send again has a 60-second cooldown. While it runs the button is `aria-disabled` and shows `auth.checkEmail.resendWait` (not announced each second). When it ends, the status says `auth.checkEmail.resendReady`. After a send: `auth.checkEmail.resent`. Supabase's own window is "60 seconds ... for the same user" on password reset ([rate limits](https://supabase.com/docs/guides/auth/rate-limits)); the same figure for resending a sign-up email: to verify.

Why one screen for every case: an attacker must not learn which emails are registered. The text says "Check {email} for a code", which is true and tells nothing. A wrong code reads the same whether or not the address has an account. `auth.checkEmail.nothing` tells a real owner of an old account what to do. What `signUp()` returns for an existing address is not documented on the Supabase pages read: to verify. The screen is the same whatever it returns.

Focus order: Code, Confirm code, Send again, Use a different email, Close (heading first, as always). Use a different email returns to the form with the email filled in.

**When sign-up is closed.** The lead may turn off "Allow new users to sign up" ("Users will be able to sign up. If this config is disabled, only existing users can sign in.", [general configuration](https://supabase.com/docs/guides/auth/general-configuration)). Whether to do so is still open: it is lead decision L4 in `docs/architecture/auth.md` §15, driven by Ward's TH-19. This design works either way.

| State | Trigger | Shows | Announce | Next |
|---|---|---|---|---|
| Open | Sign-up on (default) | 4.2 as above | none | |
| Closed, known in advance | A committed constant says sign-up is closed (for example `SIGN_UP_OPEN` in `src/auth/config.ts`). **Owner: Juno**, changed through git; it is not a `VITE_*` variable (Ward's D9). It is **UX only**: the Supabase setting "Allow new users to sign up" is the real control, and the two must match | The **Create an account** link (`auth.action.createInstead`) is not shown, in the sheet or on the Agents page. Sign in and Forgot password are unchanged. The Google button stays, because it still signs in people who already have an account | none | |
| Closed, found out by trying | `signup_disabled` from a sign-up request, or a Google return that fails because the account would be new | A notice in the view (heading plus text): `auth.signUp.closed.title` and `auth.signUp.closed.body`, with buttons **Sign in instead** (`auth.action.signInInstead`) and **Back to the forecast** | alert | Sign in |

Copy rules for the closed state: it says nothing about any particular email, so it cannot reveal whether an account exists. `signup_disabled` is documented as "Sign ups (new account creation) are disabled on the server" ([error codes](https://supabase.com/docs/guides/auth/debugging/error-codes)); that it returns the same answer for an email that already has an account: to verify. The Google case (what error a new Google user gets when sign-up is closed): to verify; until then it falls back to `auth.google.failed`. The sign-in view's intro (`auth.account.signedOutIntro`) stays true in both cases. If sign-up is closed, a stranger who finds the Account button sees only Sign in, which is the point.

### 4.3 The sign-up link landing (`/auth/confirm?token_hash=…&type=email`)

This is the fallback to typing the code. The link in the sign-up email opens a full page that **only verifies, behind a button tap** (`docs/architecture/auth.md` §7). The tap matters: some mail providers open links to scan them, which "uses up" a link that verifies on load ([email templates](https://supabase.com/docs/guides/auth/auth-email-templates)). The link works in any browser or app, because it does not depend on a code verifier. The cost: the person lands signed out and is told to sign in. That is on purpose (Ward's D7): the link opens in whatever browser the mail app picked, maybe on a device that isn't theirs, so a session left there would be a standing refresh token.

| State | Trigger | Shows | Announce | Next |
|---|---|---|---|---|
| Ready | Page loads with `token_hash` and `type=email` | `<h1>` `auth.confirm.title`, `auth.confirm.body`, button `auth.action.continue` | focus on the h1 | Tap Continue |
| Verifying | Tap | Button text `auth.status.sending`, button `aria-disabled` | status | wait, at most 10 s |
| Confirmed | `verifyOtp` succeeds, then `signOut({ scope: 'local' })` right away (no screen between) | `<h1>` `auth.confirmed.title`, `auth.confirmed.linkBody`, buttons **Sign in** (`auth.action.signIn`, opens the app's sign-in) and **Back to the forecast** (`auth.action.backToForecast`) | focus on the h1 | Sign in |
| Link used or expired | `otp_expired` or the link was already used | 4.9 "Used or expired" | alert | Get a new link |
| Unavailable | Network error, 5xx, timeout over 10 s | 4.8 | alert | Try again |

The page never says the installed app is now signed in: it can't know. The `token_hash` is removed from the address bar once handled (the page replaces its own history entry). That is a build task for supabase-auth-engineer; Ward reviews.

Focus order: heading, Continue. After confirmation: heading, Sign in, Back to the forecast.

### 4.4 Continue with Google

**The button** follows [Google's branding guidelines](https://developers.google.com/identity/branding-guidelines):
- The label is exactly **Continue with Google**, one of the three texts Google allows ("Sign in with Google", "Sign up with Google" or "Continue with Google"). It may be translated ("Localization of this text ... is permitted and encouraged"), never just "Google" ("Don't Use the term "Google" by itself in the button").
- Standard-colour "G" on a light background: "you can't change the size or color of the Google "G" logo." Use Google's light theme (white, #747775 stroke, #1F1F1F text) in light mode and the dark theme (#131314, #8E918F, #E3E3E3) in dark mode. A neutral theme (#F2F2F2, no stroke) also exists. Sable picks the theme per mode and checks contrast; the colours above are Google's figures, not mine.
- It scales only with its aspect ratio kept. The visible button follows Google's spacing; the **tap target is padded to 44 px** with transparent space if the visible button is smaller.
- Same width as the Sign in button, so it reads as an equal option.
- The G is decorative (`aria-hidden`); the accessible name is the visible label. Font: Google specifies "Google Sans Medium" at 14/20. That is smaller than our 17 px body text and must still respect text zoom to 200 % (WCAG 1.4.4). Sable decides the fallback and whether Google's font may be loaded: open question 5.
- Google recommends its Identity Services SDKs to render the button, and also allows a custom button that follows these guidelines. The flow here is the full-page redirect of `signInWithOAuth`, so the SDK's script is not needed and, as far as I can tell, the strict CSP stays untouched (Penny confirms). The button is custom, built from Google's official assets.

| State | Trigger | Shows | Announce | Next |
|---|---|---|---|---|
| Idle | | Button | none | Tap |
| Opening | Tap | Button label `auth.google.opening`, `aria-busy`, other controls still work | status | The page leaves for Google |
| Back from Google, finishing | `/auth/callback` loads with `?code=` and supabase-js exchanges it | Skeleton card, `auth.callback.loading`, at most 10 s | status | wait |
| Back from Google, success | The exchange succeeds | Straight to the page the person came from (a same-origin `next`); `code` is stripped from the URL; a status says `auth.account.signedInAs` | status | |
| Back from Google, no verifier | `?code=` but no stored verifier (started in another app or browser) | 4.9 "Other app or browser" | focus on the h1 | Go back, or sign in here |
| Cancelled | Google returns `access_denied` | Sign-in view with alert `auth.google.cancelled` | alert | Try again, or email |
| Failed | Any other error, or `provider_disabled` | Sign-in view with alert `auth.google.failed` | alert | Try again, or email |
| Returned with Back (page restored from cache) | `pageshow` with `persisted` | Button reset to idle (never stuck on "Opening Google…") | none | |
| Unavailable | Cannot reach Supabase | 4.8 | alert | |

Account linking: if the Google email matches an email-and-password account, Supabase "automatically links identities with the same email address to a single user" ([identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking)) and, to prevent pre-account takeover, "removes any other unconfirmed identities" ([identities](https://supabase.com/docs/guides/auth/identities)). The person sees nothing special: they are signed in. "Confirm email" must stay on (Ellis). What the first Google sign-in does on an installed iOS or Android app (Home Screen app and Safari have separate storage?): see Pip's note on auth in installed PWAs, to verify; this section changes if it says the redirect leaves the app.

### 4.5 Forgot password, email, set a new password

**Step 1, request.** Reached from "Forgot password?". Heading `auth.forgot.title`, intro `auth.forgot.intro`, Email (filled in if the person typed one), submit `auth.action.sendLink`, link `auth.action.backToSignIn`.

| State | Trigger | Shows | Announce | Next |
|---|---|---|---|---|
| Field error | Empty or malformed email | `auth.error.emailRequired` or `auth.error.emailInvalid` | focus on the field | Fix |
| Submitting | Valid submit | `auth.status.sending` | status | wait |
| **Check your email** (reset text) | The request finished with no error, **or with `over_email_send_rate_limit`** | The view in 4.2, reset column | focus on heading | Open the email |
| IP rate limit | `over_request_rate_limit` | Alert `auth.error.rateLimited` | alert | Wait |
| Offline, unavailable | As in 4.1 | As in 4.1 | alert | |

Why a per-address rate-limit error is shown as success: Supabase limits password-reset emails to one per user per 60 seconds. If that limit were shown as an error, repeating a request twice within a minute would show errors only for addresses that have accounts. The client's own 60-second cooldown stops honest repeats. Whether Supabase returns the error only for existing users: to verify against a real project (Tess).

**Step 2, the email.** Copy in section 6. It holds a code (primary) and a link (fallback).

**Step 3, the new-password form.** Two ways to reach it, then the same form:
- **By code (primary).** On the check-your-email screen (4.2) the person types the code and taps Confirm code. The code is verified with `verifyOtp`, and the form replaces the code field in the same sheet.
- **By link (fallback): `/auth/confirm?token_hash=…&type=recovery`.** The page first shows `<h1>` `auth.forgot.title`, `auth.confirm.body` and the button `auth.action.continue` (verify only after a tap, as in 4.3). Then it shows the form, on the session that `verifyOtp` made (`type=recovery`), which exists only for this form. The link works in any browser or app. The old design waited for a `PASSWORD_RECOVERY` event after a PKCE exchange; with `verifyOtp` this page does not need that event ([`docs/architecture/auth.md`](../../architecture/auth.md) §7; Supabase's own reset example uses the event, [reference](https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail); whether it also fires after `verifyOtp`: to verify).

| State | Trigger | Shows | Announce | Next |
|---|---|---|---|---|
| Ready to verify (link only) | `/auth/confirm` loads with `type=recovery` | `<h1>` `auth.forgot.title`, `auth.confirm.body`, button `auth.action.continue` | focus on h1 | Tap Continue |
| Verifying | Tap Continue, or Confirm code | `auth.status.sending` | status | wait, at most 10 s |
| Wrong code | `otp_expired` on the code screen | `auth.error.codeInvalid` under the code field | focus on the field | Retry, or Send again |
| Ready | Verified | `<h1>` `auth.recovery.title`, New password with Show password and `auth.hint.passwordLength`, submit `auth.action.saveNewPassword` | focus on h1 | Fill in, save |
| Field error | Empty, or shorter than `{min}` | `auth.error.passwordRequired` or `auth.error.passwordShort` | focus on the field | Fix |
| Saving | Valid submit | `auth.status.saving` | status | wait |
| Done, by code | `updateUser` succeeds, then `signOut({ scope: 'others' })`; this device stays signed in | `<h1>` `auth.recovery.done`, button **Back to the forecast** | focus on h1 | |
| Done, by link | `updateUser` succeeds, then `signOut({ scope: 'global' })`; every session ends, this one too | `<h1>` `auth.recovery.doneLink`, buttons **Sign in** (`auth.action.signIn`) and **Back to the forecast** | focus on h1 | Sign in with the new password |
| Too weak | `weak_password` | `auth.error.passwordWeak` under the field | focus on the field | Fix |
| Same as old | `same_password` | `auth.error.passwordSame` under the field | focus on the field | Fix |
| Link used or expired | Link only: `otp_expired` or already used | 4.9 "Used or expired" | alert | Get a new link |
| Unavailable | Network error, 5xx | 4.8 | alert | Try again |

**What happens to sessions (Ward's D7, `docs/security/reviews/2026-12-11-supabase-auth-design.md` §2).** The two ways in end differently:
- **By code** (typed in the app the person is already using): right after `updateUser` succeeds, `src/auth/` calls `signOut({ scope: 'others' })`. Every other session ends and this device stays signed in, so `auth.recovery.done` says "You're signed in".
- **By link** (`/auth/confirm?type=recovery`): the session exists only for the form. After `updateUser` succeeds, `src/auth/` calls `signOut({ scope: 'global' })`, so every session ends, including this one. The page says `auth.recovery.doneLink` ("Password changed. Sign in with your new password.") and offers **Sign in**. Why: the link opens in whatever browser the mail app picked, sometimes not the person's device, and a session left there would last. A fresh sign-in also gives a `password` sign-in method. If the person leaves the form unfinished, a `recovery` session stays in that browser; it never passes Approve.

The lead also turns on Supabase's "Password changed" notification email. Ending sessions is quiet in the copy; the email tells the owner. Access tokens already issued elsewhere still work until they expire (up to 15 minutes), so no copy says other devices are locked out at once.

Focus order: heading, New password, Show password, Save new password. After "Done": heading, Back to the forecast (by link: heading, Sign in, Back to the forecast).

### 4.6 Sign out

The signed-in view of the Account sheet:

```
+----------------------------------+
| Account                  [Close] |
| Signed in as ana@example.com     |
| Open the Agents page             |  <- only for super_admin (hint, not security)
|  [         Sign out           ]  |
|  [  Sign out everywhere       ]  |
|  Signs you out on every device.  |
+----------------------------------+
```

| State | Trigger | Shows | Announce | Next |
|---|---|---|---|---|
| Signed in | Open the sheet while signed in | The view above | none | |
| Signing out | Tap Sign out | The session is removed from this device at once; the sheet switches to the sign-in view | status `auth.status.signedOut`; focus on heading | |
| Signing out everywhere | Tap Sign out everywhere | Button text `auth.status.signingOut` until the server answers, then as above | status `auth.status.signedOut` | |
| Everywhere failed | Offline or server error | Alert `auth.error.offline` or `auth.unavailable.title`; the person **stays signed in** (supabase-js clears a global sign-out locally only after the server confirms) | alert | Try again |
| On the Agents page | Sign out | The page replaces its content with the sign-in view and the status | status | |

Supabase `signOut`: "the default `scope` is `'global'`", which ends every session on every device. `local` ends this device. `others` ends the rest ([reference](https://supabase.com/docs/reference/javascript/auth-signout)). **Decided (Ellis, `docs/architecture/auth.md` §6):** **Sign out** calls `signOut({ scope: 'local' })` and **Sign out everywhere** calls `signOut({ scope: 'global' })`, always with the scope written out because the default is `global`. `others` is used only after a password change by code (4.5); after a password change by link the call is `global`, and after the sign-up link `local` (4.3). The reference also says: "There is no way to revoke a user's access token jwt until it expires." Neither the buttons nor the copy say access ends the instant they are tapped. No confirmation dialog: signing out loses nothing and signing in again takes seconds (HIG: alerts only for what people can't undo).

Focus order: Close, Open the Agents page, Sign out, Sign out everywhere.
Keys: `auth.account.title` (heading), `auth.account.button` (the toolbar button's name), `auth.account.signedInAs`, `auth.account.openAgents`, `auth.action.signOut`, `auth.action.signOutEverywhere`, `auth.hint.signOutEverywhere`, `auth.status.signingOut`, `auth.status.signedOut`, `auth.close`.

### 4.7 Session expired

An expired session is the app noticing, not an event the person caused.

| Trigger | What happens |
|---|---|
| Refresh fails for a definite auth reason: `refresh_token_not_found`, `refresh_token_already_used`, `session_expired`, `session_not_found`; or an `/api/*` call returns 401 | The session is removed from the device |
| Refresh fails because the network is down or Supabase is down | **Nothing.** The person stays signed in locally; no sign-out, no banner |

| Where | Shows | Announce | Next |
|---|---|---|---|
| Forecast app | Nothing at that moment. The next time the Account sheet opens it shows the sign-in view | none | |
| Agents page, idle | Panel `auth.expired.title` + `auth.expired.body`, then the sign-in view (email filled in from memory) | alert | Sign in; the page returns to the same screen |
| Agents page, mid-request (a chat stream, a job, Approve) | The request stops. Same panel. **Approve is never retried automatically** | alert | Sign in, then the person decides again |

An unsent chat message stays in memory while the page is open, so signing in with email and password (no reload) does not lose it. Google sign-in reloads the page and does lose it; this is stated plainly in the build notes, not hidden. Keeping drafts in storage is Ward's call (it is a place text could leak from).

**Confirm it's you before Approve.** Approve needs a recent sign-in: at most 600 seconds old (`docs/security/console-rules.md` §1.1, decided). The server answers `401 reauth_required` when it isn't. Pressing Approve then opens a dialog: title `auth.reauth.title`, body `auth.reauth.body`, the sign-in view without the sheet's intro, and Cancel. The proposal and its diff are stored on the server, so a Google redirect during re-sign-in does not lose them. After success the Approve confirmation (which names the files) opens as before.

**Two-step check at Approve (`401 mfa_required`).** This state exists only if the lead decides yes on MFA for `super_admin` (lead decision L2 in `docs/architecture/auth.md` §15; Ward recommends it, `docs/security/console-rules.md` §1.2). With MFA on, Approve needs the session to be at assurance level `aal2`, otherwise the server answers `401 mfa_required`. A TOTP step-up in the current session passes (console rules §1.1). Wording avoids "MFA" and "TOTP": people see "two-step" and "authenticator app".

| State | Trigger | Shows | Announce | Next |
|---|---|---|---|---|
| Needs the code | `mfa_required` and an authenticator app is enrolled | A dialog over the proposal: `auth.mfa.title`, `auth.mfa.body`, field `auth.field.code` (`autocomplete="one-time-code"`, paste allowed, one field), button `auth.action.confirmCode`, Cancel | focus on the dialog heading | Type the code |
| Checking | Tap Confirm code | `auth.status.sending` | status | wait |
| Wrong code | Challenge fails | `auth.mfa.codeInvalid` under the field, focus on the field | field reads its error | Retry |
| Passed | Code accepted | Dialog closes; the Approve confirmation (which names the files) opens; **Approve is not sent for the person** | focus moves into the confirmation | The lead taps Approve again |
| Not set up | `mfa_required` and no authenticator app enrolled | The same dialog with `auth.mfa.notSetUp.title`, `auth.mfa.notSetUp.body`, button `auth.mfa.action.setUp`, Cancel | focus on the dialog heading | Set up |
| Offline, unavailable | Network error | `auth.error.offline` or `auth.unavailable.title` in the dialog | alert | Try again |

Rules: the dialog never says why the server wants it beyond "approve this change", and never offers to skip. Cancel returns to the proposal with nothing changed. A wrong code is the same message for every cause (expired, mistyped), so it tells an attacker nothing. The screens to **set up** two-step sign-in (scan a code, type the first code, keep recovery in mind) are **not designed yet**: they wait for the lead's MFA decision, then Wren designs them in this file (Account sheet, signed-in view, for `super_admin` only). Until then `auth.mfa.action.setUp` is a placeholder name. Accessibility: a QR code needs a text alternative, so enrolment must also show the secret as text that can be copied (what Supabase's TOTP enrolment returns, <https://supabase.com/docs/guides/auth/auth-mfa/totp>: to verify).

### 4.8 Sign-in unavailable (Supabase down or paused)

| Where | Shows |
|---|---|
| Account sheet, after a sign-in, sign-up, reset or Google attempt fails online | Alert in the form: **Sign-in isn't available right now** (`auth.unavailable.title`), `auth.unavailable.body`, button `action.tryAgain`, link `auth.action.backToForecast` |
| Agents page on load | The same, as the page's only content. **Nothing from the console is shown** (the page fails closed). Under it: `auth.unavailable.console` |
| Forecast app, anywhere else | No change. No banner, no alert, no error at launch |

If the person is offline (`navigator.onLine` false) the message is `auth.error.offline` instead, because "unavailable" would blame the wrong thing. A paused Supabase project (Free plan inactivity: to verify) looks like "unavailable" to the app. Only the lead can restore it in the Supabase dashboard (Ellis documents the steps). The public beach app is unaffected, which is the point of keeping auth out of the forecast path.

Focus order: heading, Try again, Back to the forecast.

### 4.9 Not authorised, and links that don't work

**Not authorised.** A signed-in person without the `super_admin` role opens the Agents page. The page shell is static, so it loads, asks `/api/agents`, gets 403 and shows only:

```
Agents
+----------------------------------+
| You don't have access to Agents  |
| ana@example.com can't open this  |
| page. If that's a mistake, ask   |
| the project lead.                |
|  [   Back to the forecast     ]  |
|  [        Sign out            ]  |
+----------------------------------+
```

| State | Trigger | Shows | Announce | Next |
|---|---|---|---|---|
| Checking | Page loads | Skeleton, `auth.status.checking` | status | wait |
| Signed out | 401 or no session | Sign-in view with intro `auth.console.signInPrompt` | focus on h1 | Sign in |
| **Not authorised** | 403 | `<h1>` `auth.denied.title`, `auth.denied.body` (with `{email}`), buttons **Back to the forecast** and **Sign out** | focus on h1 | |
| Allowed | 200 | The console | focus on its h1 | |
| Unavailable | Cannot reach Supabase or `/api/agents` | 4.8 | alert | |

The page never shows the role, a list of agents, or any hint of what is behind the door before the server says yes. 401 means "sign in" and 403 means "this account can't", so the two are different screens. If a role is taken away while the page is open, the next request returns 403 and the same screen replaces the console.

Focus order: heading, Back to the forecast, Sign out.

**A link that can't be used** (`/auth/confirm` for both email types, and `/auth/callback` for Google):

| Case | Where | Trigger | `<h1>` | Body | Buttons |
|---|---|---|---|---|---|
| Used or expired | `/auth/confirm` | `otp_expired`, or the link was already used | `auth.link.expired.title` | `auth.link.expired.body` | **Get a new link** (`auth.action.getNewLink`: opens the reset request, or the sign-up check-your-email screen), **Back to sign in**, **Back to the forecast** |
| Other app or browser | `/auth/callback` only | `?code=` but no stored code verifier (Google started elsewhere) | `auth.link.otherBrowser.title` | `auth.link.otherBrowser.body` | **Sign in** (`auth.action.signIn`), **Back to the forecast** |

**Email links and other browsers, after the code-first redesign** (`docs/architecture/auth.md` §7). Pip found that a PKCE `?code=` that arrives where no verifier is stored is silently ignored. So email links no longer use PKCE:
- The **code** is typed on the screen the person is already on, so there is nothing to open and no browser to match.
- The **link** goes to `/auth/confirm` and calls `verifyOtp({ token_hash, type })`, which needs no verifier. It works in Safari, in the mail app's browser or in the installed app. The cost is that it ends with "Your email is confirmed. Open Beach Day and sign in." (`auth.confirmed.linkBody`), because the app the person started in may not share the session.
- The "same app or browser" advice and the `auth.checkEmail.sameBrowser` line are gone. The only case that still needs the same app or browser is Google (`/auth/callback`), and there the person who landed in the wrong place gets the "Finish where you started" screen.
- Mail scanners can use up a link that verifies on load ([email templates](https://supabase.com/docs/guides/auth/auth-email-templates): the scan "uses up the `{{ .ConfirmationURL }}` link", and the user sees "Token has expired or is invalid"). The verify-only-after-a-tap page and the code avoid it; real scanner behaviour: to verify (Ellis, Tess). The "used or expired" screen still says "used already" and offers a new link in one tap.
- **To verify** (Pip, Tess): which app an email link opens on iPhone and on Android, and whether the iOS Home Screen app and Safari share storage.

## 5. Error map

| Supabase code ([list](https://supabase.com/docs/guides/auth/debugging/error-codes)) | Screen | Copy key |
|---|---|---|
| `invalid_credentials` | Sign in | `auth.error.signInFailed` |
| `email_not_confirmed` | Sign in | `auth.error.emailNotConfirmed` (if the order is verified, else `auth.error.signInFailed`) |
| `weak_password` | Create account, new password | `auth.error.passwordShort` or `auth.error.passwordWeak` |
| `same_password` | New password | `auth.error.passwordSame` |
| `over_request_rate_limit` | Any | `auth.error.rateLimited` |
| `over_email_send_rate_limit`, `user_already_exists`, `email_exists` | Create account, reset | The normal check-your-email screen (never an error) |
| `otp_expired` (typed code) | Check your email | `auth.error.codeInvalid` under the code field |
| `otp_expired` (email link), `flow_state_expired` | `/auth/confirm`, `/auth/callback` | `auth.link.expired.*` |
| `?code=` with no stored verifier (silently ignored by auth-js, so detect it in our page) | `/auth/callback` | `auth.link.otherBrowser.*` |
| `session_expired`, `session_not_found`, `refresh_token_not_found`, `refresh_token_already_used` | Anywhere | Silent sign-out, then `auth.expired.*` on the Agents page |
| `provider_disabled`, Google `error=access_denied` | Google | `auth.google.failed`, `auth.google.cancelled` |
| `signup_disabled` | Create account, Google return | `auth.signUp.closed.*` |
| `validation_failed`, anything else | Any form | `auth.error.unknown` |
| 401 `mfa_required` (from Approve) | Approve | `auth.mfa.*` (code dialog, or "not set up") |
| 401 `reauth_required` (from Approve) | Approve | `auth.reauth.*` |
| `request_timeout`, `unexpected_failure`, network error, 5xx | Any | 4.8 `auth.unavailable.*` (or `auth.error.offline`) |
| 401 from `/api/*` | Agents page | Sign-in view (`auth.expired.*` if it had been signed in) |
| 403 from `/api/*` | Agents page | `auth.denied.*` |

## 6. Copy

All keys, with budgets and Spanish, are in `copy.auth.en.json` and `copy.auth.es.json` (98 keys). The rules behind them: plain words, sentence case, no exclamation marks, no filler, one vocabulary (sign in, sign out, Account), no concatenated sentences (placeholders only for email, seconds and the minimum length), and about 30 % room for Spanish. The lint checks all of them (AC-A13 in section 8). The lint script could not be run when this was written: see its README.

Key examples that matter most:
- `auth.checkEmail.reset`: "If an account exists for {email}, we've sent a code and a link to reset the password."
- `auth.error.signInFailed`: "Email or password is incorrect. Try again or reset your password."
- `auth.google.button`: "Continue with Google" (exact)
- `auth.unavailable.title` + `.body`: "Sign-in isn't available right now" / "The forecast still works. Try again in a few minutes."

**The two emails** (written in the Supabase dashboard by the lead, Email Templates page; variables `{{ .Token }}`, `{{ .Email }}`, `{{ .SiteURL }}` and `{{ .TokenHash }}`, [source](https://supabase.com/docs/guides/auth/auth-email-templates)). Plain text, code first, no images of text, no safety wording. **The texts below are copied from `docs/architecture/auth.md` §14, which is the canonical copy; if they differ, §14 wins and this file is wrong.**

*Confirm signup*
- Subject: `Confirm your email for Beach Day`
- Body: `Your Beach Day code for {{ .Email }} is {{ .Token }}. Type it on the screen where you created your account.` / `Or open this link to confirm, then sign in: {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` / `If you didn't ask, you can ignore this email.`

*Reset password*
- Subject: `Reset your Beach Day password`
- Body: `Your code to reset your Beach Day password is {{ .Token }}. Type it on the screen where you asked for it.` / `Or open this link to set a new password: {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery` / `The code and link work once. If you didn't ask, you can ignore this email; your password hasn't changed.`

The template text is not in the deck lint (the dashboard holds it). The app copy matches it: the check-your-email screens say "code" first (`auth.checkEmail.signUp`, `auth.checkEmail.reset`) and `auth.checkEmail.codeHint` says where to type it.

## 7. Accessibility checklist (WCAG 2.2 AA)

| Criterion | How these screens meet it |
|---|---|
| 1.3.1, 4.1.2 | Labels bound with `for`/`id`; headings in order (h1 on pages, h2 in the sheet); `<dialog>` with `aria-labelledby` |
| 1.3.5 Input purpose | `autocomplete` values in section 3 |
| 1.4.1 | Errors use an icon and text, not colour alone |
| 1.4.3, 1.4.11 | Text 4.5:1, borders and focus rings 3:1, in light, dark and sunlight; Sable checks the Google button's own colours too |
| 1.4.4, 1.4.10 | 200 % text and 320 px width with no loss or sideways scroll; Spanish about 30 % longer fits without truncation |
| 2.4.2 | Each state sets its own `document.title` |
| 2.4.3, 2.4.7, 2.4.11 | Focus orders above; visible focus ring; sticky bars never hide the focused field |
| 2.5.3 | Visible label is in the accessible name ("Continue with Google", "Show password") |
| 2.5.7 | No drag anywhere. The sheet grabber, if used, is a button |
| 2.5.8 | Every control at least 44 × 44 px; nothing under 24 |
| 3.2.6 | "Account" is in the same place on every screen of the forecast app |
| 3.3.1, 3.3.3 | Errors in text, next to the field, saying how to fix it |
| 3.3.7 | Email kept between views; no confirm-password field |
| 3.3.8 | Paste, password managers, `autocomplete`, Google as the alternative, no puzzle |
| 4.1.3 | One polite `status` and one `alert` region per view, in the DOM before they fill |

Motion: the view change in the sheet is a fade or nothing under `prefers-reduced-motion`. The 60-second cooldown has no animation.

## 8. Acceptance criteria (for Tess)

- **AC-A1** Given a signed-out person on Today, when the app starts, then no auth alert, sheet or banner appears and the forecast loads.
- **AC-A2** Given the Account sheet in any view, then the password field accepts paste, has the right `autocomplete`, and no field has `autocomplete="off"` (axe plus a Playwright paste test).
- **AC-A3** Given an email that has an account and one that does not, when each is used in sign-up and in reset, then the screens, the texts and the focus behaviour are identical.
- **AC-A4** Given wrong credentials, then the alert is `auth.error.signInFailed` and never says which part was wrong.
- **AC-A5** Given a sheet open on any auth view, then Tab stays inside it, Esc closes it, and focus returns to the Account button.
- **AC-A6** Given a submit with an invalid email, then focus is on the email field, `aria-invalid` is true, and `aria-describedby` points at the error text.
- **AC-A7** Given Supabase unreachable (route mocked to fail), then the forecast works, and the Agents page shows only the unavailable message and no console content.
- **AC-A8** Given a signed-in `user`, when the Agents page loads and `/api/agents` returns 403, then `auth.denied.title` shows and nothing else from the console.
- **AC-A9** Given an expired refresh token, then the Agents page shows the expired panel and Approve is not retried; given only a network failure, then the person stays signed in.
- **AC-A10** Given `/auth/confirm` with an expired or used `token_hash`, or `/auth/callback?code=` with no stored verifier, then the matching 4.9 screen shows and the URL no longer holds the code or `token_hash` afterwards. Given `/auth/confirm` with a good `token_hash`, then nothing is verified until the Continue button is tapped.
- **AC-A10c** Given `/auth/confirm` with `type=email` and a good `token_hash`, when Continue is tapped, then the session is removed from the device right after `verifyOtp` and the page shows `auth.confirmed.linkBody` with Sign in. Given `type=recovery`, after the new password is saved the page shows `auth.recovery.doneLink`, every session is ended, and Sign in is offered. Given a reset by code, the device stays signed in and `auth.recovery.done` shows.
- **AC-A10b** Given the check-your-email screen, then the code field has `autocomplete="one-time-code"`, accepts paste, and a wrong code shows `auth.error.codeInvalid` without saying whether the account exists.
- **AC-A11** Given the Google button in each theme, then its label is exactly "Continue with Google", the G is `aria-hidden`, the hit area is at least 44 × 44 px, and it has the same width as the submit button.
- **AC-A12** Given 200 % text and the Spanish deck at 320 px, then no auth screen truncates text or scrolls sideways.
- **AC-A14** Given sign-up is closed (flag set, or `signup_disabled` returned), then no screen says which emails have accounts, Create an account is hidden or replaced by `auth.signUp.closed.*`, and Sign in still works.
- **AC-A15** Given Approve returns `401 mfa_required`, then the two-step dialog opens over the proposal, Approve is not retried until the person taps it again, a wrong code shows `auth.mfa.codeInvalid`, and the code field accepts paste and has `autocomplete="one-time-code"`.
- **AC-A13** No auth string contains "safe", "log in", an exclamation mark, or a phrase that says whether an account exists (`node lint-copy.mjs` exits 0).

## 9. Open questions for the lead

1. **Minimum password length** (`{min}`), still open: **15** is Ellis's proposal (`docs/architecture/auth.md` §6), following OWASP ("shorter than 15 characters are considered to be weak" without MFA). Supabase's floor is 8. The lead may overrule; the copy only holds `{min}`.
2. **Terms and privacy.** We collect an email address. Do we need a privacy link on Create account, and who writes it? Not designed.
3. **Delete my account.** Apple's HIG: "If you help people create an account within your app or game, you must also help them delete it, not just deactivate it." That binds native apps, but it is the right behaviour too. Not designed; it would add a button in the Account sheet and a server action that needs a secret key, which the plan forbids (the secret key is never used). So deletion would be a request to the lead for now.
4. **What does a regular user get? Is sign-up open?** (Ellis's L4, Ward's TH-19, `docs/architecture/auth.md` §15.) Today a regular user gets only an account. If that stays so, "Create account" invites people to make an account that does nothing. Consider hiding Create account in the public app until there is a reason to have one, and leaving sign-in for the lead.
5. **Google button font** (Google Sans Medium, 14 px) against our text-zoom rule. Sable and Remy.
6. **Sign out wording**: settled. Sign out is this device (`local`), Sign out everywhere is every device (`global`). The hint line says so.
7. **Two-step sign-in for the lead (L2).** The failure copy is written (4.7). The set-up screens are not designed until the lead decides.

## 10. Verify list

Not confirmed by the sources read, so not stated as fact above: the `signUp` response for an existing email; whether `email_not_confirmed` needs the right password first; Supabase's per-user rate limit on sign-up resend; email link and code lifetime, and the code's length and format; whether `PASSWORD_RECOVERY` also fires after `verifyOtp`; whether mail scanners really consume a link; what a paused project returns; which CAPTCHA modes pass 3.3.8; iOS Home Screen app versus Safari storage and where email links open (Pip); `autocomplete="username"` on the sign-up email across managers (Tess).

## Sources

- Apple HIG, Managing accounts: <https://developer.apple.com/design/human-interface-guidelines/managing-accounts> (read through <https://developer.apple.com/tutorials/data/design/human-interface-guidelines/managing-accounts.json>)
- Google, Sign in with Google branding guidelines: <https://developers.google.com/identity/branding-guidelines>
- WCAG 2.2 Understanding: 3.3.8 <https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html>, 1.3.5 <https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html>, 3.3.1 <https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html>, 4.1.3 <https://www.w3.org/WAI/WCAG22/Understanding/status-messages>
- HTML Standard, autofill field names: <https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#autofill-field-name>
- web.dev, Sign-in form best practices: <https://web.dev/articles/sign-in-form-best-practices>
- OWASP, Authentication: <https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html>; Forgot Password: <https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html>
- Supabase: passwords <https://supabase.com/docs/guides/auth/passwords> · password security <https://supabase.com/docs/guides/auth/password-security> · PKCE flow <https://supabase.com/docs/guides/auth/sessions/pkce-flow> · sessions <https://supabase.com/docs/guides/auth/sessions> · error codes <https://supabase.com/docs/guides/auth/debugging/error-codes> · rate limits <https://supabase.com/docs/guides/auth/rate-limits> · `signOut` <https://supabase.com/docs/reference/javascript/auth-signout> · `resetPasswordForEmail` <https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail> · identity linking <https://supabase.com/docs/guides/auth/auth-identity-linking> · identities <https://supabase.com/docs/guides/auth/identities> · Google login <https://supabase.com/docs/guides/auth/social-login/auth-google> · email templates <https://supabase.com/docs/guides/auth/auth-email-templates> · CAPTCHA <https://supabase.com/docs/guides/auth/auth-captcha> · general configuration <https://supabase.com/docs/guides/auth/general-configuration>
