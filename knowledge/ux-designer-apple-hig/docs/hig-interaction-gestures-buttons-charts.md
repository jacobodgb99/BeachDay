# Interaction: buttons, gestures, charts, and WCAG 2.2 interaction criteria

Sources:
- Buttons: <https://developer.apple.com/design/human-interface-guidelines/buttons>
- Gestures: <https://developer.apple.com/design/human-interface-guidelines/gestures>
- Charts: <https://developer.apple.com/design/human-interface-guidelines/charts>
- Accessibility: <https://developer.apple.com/design/human-interface-guidelines/accessibility>
- WCAG 2.2: target size (minimum) <https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum>, focus not obscured <https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum>, dragging movements <https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements>, use of color <https://www.w3.org/WAI/WCAG22/Understanding/use-of-color>, accessible authentication <https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum>

## Buttons and targets
- HIG: "A button initiates an instantaneous action." "include enough space around a button so that people can visually distinguish it from surrounding components".
- HIG control sizes: iOS/iPadOS **default 44×44 pt, minimum 28×28 pt**.
- WCAG 2.5.8: "The size of the target for pointer inputs is at least 24 by 24 CSS pixels" (with exceptions). **Beach Day uses the stricter 44×44 CSS px** for every tap target, because the app is used one-handed, outdoors.

## Gestures (quotes)
- "Give people more than one way to interact with your app… Don't assume that people can use a specific gesture to perform a given task."
- "people expect tap to activate or select an object. Avoid using a familiar gesture" for something else.
- "Indicate when a gesture isn't available."
- "Add custom gestures only when necessary."
- WCAG 2.5.7: "All functionality that uses a dragging movement for operation can be achieved by a single pointer without dragging". So swiping between days also has Previous/Next buttons, and sheet resizing has the grabber button.

## Focus (WCAG 2.4.11)
- "When a user interface component receives keyboard focus, the component is not entirely hidden due to author-created content." The fixed tab bar must not cover focused items: add `scroll-padding-bottom` equal to the bar height.

## Charts (quotes)
- Provide "labels that name items like axes, grid lines, ticks, or marks, and accessibility labels that describe chart elements".
- "If you don't use Audio Graphs, you need to provide an overview of the chart's structure and purpose." Audio Graphs is native-only, so the web chart gets a text summary and a data table.
- "describing the colors that visually represent them can add unnecessary information". Name the series, not the colours.
- Bar charts: "use zero for the lower bound of the Y axis".
- Summaries can be better than per-point labels: Maps "provides accessibility labels that summarize the elevation changes over a portion of the route".
- WCAG 1.4.1: "Color is not used as the only visual means of conveying information".

## Sign-in and account screens (WCAG 3.3.8; Supabase Auth, D-007)
This section replaces the old "Console login" note. The console password gate is superseded by the Supabase Auth design (D-007, **Accepted 2026-12-14**; the lead's open questions stay open: MFA, sign-up on or off, password length). The full flows are in `docs/design/ux/auth-flows.md`. Facts checked on 2026-12-11.

Sources:
- WCAG 2.2 SC 3.3.8 <https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html>
- WCAG 2.2 SC 1.3.5 <https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html> and SC 3.3.1 <https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html>
- HTML autofill field names <https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#autofill-field-name>
- web.dev, sign-in form best practices <https://web.dev/articles/sign-in-form-best-practices>
- Google, Sign in with Google branding guidelines <https://developers.google.com/identity/branding-guidelines>
- OWASP, Authentication Cheat Sheet <https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html> and Forgot Password Cheat Sheet <https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html>
- Supabase: passwords <https://supabase.com/docs/guides/auth/passwords>, PKCE flow <https://supabase.com/docs/guides/auth/sessions/pkce-flow>, error codes <https://supabase.com/docs/guides/auth/debugging/error-codes>, `signOut` <https://supabase.com/docs/reference/javascript/auth-signout>, rate limits <https://supabase.com/docs/guides/auth/rate-limits>, identity linking <https://supabase.com/docs/guides/auth/auth-identity-linking>, CAPTCHA <https://supabase.com/docs/guides/auth/auth-captcha>
- Apple HIG, Managing accounts <https://developer.apple.com/design/human-interface-guidelines/managing-accounts>. The page is script-rendered; the quotes below come from its JSON form, `https://developer.apple.com/tutorials/data/design/human-interface-guidelines/managing-accounts.json`.

### Passwords and 3.3.8
- SC 3.3.8: "A cognitive function test (such as remembering a password or solving a puzzle) is not required for any step in an authentication process unless that step provides at least one of" these: an **Alternative** ("Another authentication method that does not rely on a cognitive function test"), a **Mechanism** ("A mechanism is available to assist the user in completing the cognitive function test"), Object Recognition, Personal Content.
- Understanding 3.3.8: "Blocking people from pasting into authentication fields" forces transcription and fails the criterion unless another method is available. Password managers count as a mechanism.
- OWASP: "Allow users to paste into the username, password, and MFA fields." and "There should be no password composition rules limiting the type of characters permitted." Length: "Maximum password length should be at least 64 characters". Minimum: shorter than 8 is weak with MFA, shorter than 15 without. Supabase's own advice: "Anything less than 8 characters is not recommended." The proposal in `docs/architecture/auth.md` §6 is 15 (the lead may overrule); the hint copy uses a `{min}` placeholder.
- Beach Day rule: the password field allows paste, uses `autocomplete`, never `autocomplete="off"`, and has no CAPTCHA puzzle. "Continue with Google" is the "Alternative" for people who can't remember a password. If the lead turns on CAPTCHA for sign-up (Supabase supports hCaptcha and Cloudflare Turnstile), it must not be a puzzle with no alternative. Which variants are accessible: to verify.

### Autocomplete values
- HTML spec: `username` = "A username"; `email` = "Email address"; `new-password` = "A new password (e.g. when creating an account or changing a password)"; `current-password` = "The current password for the account identified by the username field (e.g. when logging in)".
- web.dev: "For email inputs use `autocomplete="username"`, since `username` is recognized by password managers in modern browsers"; use `current-password` in a sign-in form and `new-password` in a sign-up form; `type="email"` gives mobile users the right keyboard; a Show password button needs `type="button"` and an `aria-label`.
- Beach Day rule: sign-in and sign-up use `username` on the email field (so managers save the pair). The reset-request form has no password, so its email field uses `email`. The task brief said "email"; this follows web.dev instead. Test on iOS Passwords and Chrome: to verify.

### Errors that don't reveal accounts
- OWASP: "An application should respond (both HTTP and HTML) in a generic manner." Examples: "Login failed; Invalid user ID or password." / "If that email address is in our database, we will send you an email to reset your password" / "A link to activate your account has been emailed to the address provided."
- OWASP Forgot Password: "Return a consistent message for both existent and non-existent accounts." and "Ensure that responses return in a consistent amount of time".
- Supabase: "To prevent user enumeration, `resetPasswordForEmail()` doesn't reveal whether an account exists for the given email address." What `signUp` returns for an address that already has an account: not documented on the pages read, so design for the worst case: **always show the same "check your email" screen** (to verify).
- WCAG 3.3.1: "the item that is in error is identified and the error is described to the user in text." Colour alone is not enough.
- Supabase error codes we map to copy: `invalid_credentials`, `email_not_confirmed`, `weak_password`, `same_password`, `over_request_rate_limit`, `over_email_send_rate_limit`, `flow_state_not_found`, `flow_state_expired`, `otp_expired`, `session_expired`, `session_not_found`, `refresh_token_not_found`, `refresh_token_already_used`, `signup_disabled`, `request_timeout`, `unexpected_failure`. Whether `email_not_confirmed` is returned only after the password matched: to verify (if not, show the generic sign-in error instead).

### Email links, PKCE and other browsers
- Supabase PKCE: "The code verifier is created and stored locally when the Auth flow is first initiated." and "the code exchange must be initiated on the same browser and device where the flow was started." The code "has a validity of 5 minutes and can only be exchanged for an access token once." So a link opened in another browser or app can't finish. The error shown there: not documented on the page (`flow_state_not_found` is the nearest code, to verify).
- Beach Day rule (updated 2026-12-14, Ellis's canonical routes): email links do not use PKCE. The person types the **code** from the email on the screen they are on (`autocomplete="one-time-code"`, HTML spec: "One-time code used for verifying user identity"), or opens the fallback link, which lands on `/auth/confirm` and only verifies after a button tap (mail scanners can "use up" a link that verifies on load: <https://supabase.com/docs/guides/auth/auth-email-templates>). Only the Google return (`/auth/callback`) still needs the same app or browser, and it has a "Finish where you started" screen. What an iOS Home Screen app and Safari share: Pip's note (to verify).

### Sign out and sessions
- Supabase `signOut`: "the default `scope` is `'global'`", which signs the user out of every device; `local` ends this device only; `others` ends the other sessions. And: "There is no way to revoke a user's access token jwt until it expires." So copy must never promise that access ends the instant someone signs out.
- Beach Day rule: "Sign out" (this device, `local`) and "Sign out everywhere" (`global`) are two buttons. Decided by Ellis in `docs/architecture/auth.md` §6, which also signs the other sessions out after a password change by code (`others`). Ward's D7 (2026-12-14): the sign-up link (`type=email`) signs out locally right after `verifyOtp`, so the person signs in; the reset link (`type=recovery`) signs out everywhere (`global`) after the new password is saved, and the page says "Password changed. Sign in with your new password."
- Refresh tokens "can only be used once"; a reused one terminates the whole session. That is the "session expired" screen's trigger, together with a 401 from `/api/*`.

### Google button (branding guidelines)
- Allowed call to action: "Sign in with Google", "Sign up with Google" or "Continue with Google". "Localization of this text… is permitted and encouraged." "Don't Use the term "Google" by itself in the button to represent the action of Sign in with Google."
- "you can't change the size or color of the Google "G" logo." It "must be the standard color version… and appear on a white background" (light theme). Light: white fill, #747775 1px inside stroke, #1F1F1F text. Dark: #131314 fill, #8E918F stroke, #E3E3E3 text. Neutral: #F2F2F2 fill, no stroke, #1F1F1F text. Font: "Google Sans Medium", 14/20. Scaling must "preserve the aspect ratio".
- "The Sign in with Google button should be displayed at least as prominently as other third party sign-in options." and the button's "A11y label" is "Label text for screen readers".
- Beach Day rule: a custom button built from the official assets, label exactly "Continue with Google", same width as the email submit button, 44 px minimum hit area. The G is decorative (`aria-hidden`), so the accessible name is the visible text (WCAG 2.5.3 label in name).

### Apple HIG, Managing accounts
- "Delay sign-in for as long as possible." and "Ask people to create an account only if your core functionality requires it; otherwise, let people enjoy your app or game without one." Beach Day: the forecast needs no account; sign-in only sits behind the Account button and the Agents page.
- "Always identify the authentication method you offer." (e.g. "Sign In with Face ID" rather than a generic "Sign In".) Beach Day: the Google button says Google.
- "If you help people create an account within your app or game, you must also help them delete it, not just deactivate it." Account deletion is not designed yet (open question in `auth-flows.md`).
