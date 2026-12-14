# Email and password sign-up, sign-in, reset

Sources (fetched 2026-12-11):
- Password-based Auth: <https://supabase.com/docs/guides/auth/passwords>
- Password security: <https://supabase.com/docs/guides/auth/password-security>
- supabase-js reference (signUp, resetPasswordForEmail, updateUser, reauthenticate, onAuthStateChange; text taken from <https://supabase.com/llms/js.txt>): <https://supabase.com/docs/reference/javascript/auth-signup>, <https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail>, <https://supabase.com/docs/reference/javascript/auth-updateuser>, <https://supabase.com/docs/reference/javascript/auth-onauthstatechange>
- OWASP Forgot Password Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html>
- Custom SMTP: <https://supabase.com/docs/guides/auth/auth-smtp>

## Sign up
- "Email authentication is enabled by default. You can configure whether users need to verify their email to sign in. On hosted Supabase projects, this is true by default."
- `signUp()`: "By default, the user needs to verify their email address before logging in." "If **Confirm email** is enabled, a `user` is returned but `session` is null."
- "If signUp() is called for an existing confirmed user: When both **Confirm email** and **Confirm phone** (even when phone provider is disabled) are enabled in your project, an obfuscated/fake user object is returned. When either ... is disabled, the error message, `User already registered` is returned."
- The redirect after confirming: "This URL must be configured as a Redirect URL" (`emailRedirectTo`). "If you don't specify a redirect URL, the user is automatically redirected to your site URL. This defaults to `localhost:3000`".
- "`signUp()` ... The PKCE flow cannot be used when autoconfirm is enabled."

Beach Day:
- Keep **Confirm email** on. It also matters for Google: Supabase links identities with the same email, and "Linking an identity to a user with an unverified email address could lead to pre-account takeover attacks" (<https://supabase.com/docs/guides/auth/identities>).
- The "check your email" screen must read the same whether or not the address was already registered (OWASP: "Return a consistent message for both existent and non-existent accounts"). With Confirm email on, Supabase already returns an obfuscated user for an existing confirmed account, so the UI can show one message for both outcomes.
- `options.data` on `signUp` goes to `raw_user_meta_data`, which the user controls. The profile trigger never reads it for the role (`profiles-rls-and-roles.md`).

## Sign in
- `signInWithPassword({ email, password })`. Rate limit: token endpoint, 150 requests per 5 minutes per IP (`limits-smtp-plan-mfa.md`). The browser calls Supabase directly, so the limit counts the visitor's own IP, not a shared Netlify IP.
- Password strength settings are in the dashboard: "Set a large minimum password length. Anything less than 8 characters is not recommended." "Leaked password protection is available on the Pro Plan and above." (Not on Free.)

## Forgot password
- "`resetPasswordForEmail()` doesn't reveal whether an account exists for the given email address. When no user is associated with the address, Supabase Auth won't send an email, though the method still returns without an error."
- "The `resetPasswordForEmail()` only sends a password reset link to the user's email. To update the user's password, see `updateUser()`."
- "A `PASSWORD_RECOVERY` event will be emitted when the password recovery link is clicked." From `onAuthStateChange`: "`PASSWORD_RECOVERY`: Emitted instead of the `SIGNED_IN` event when the user lands on a page that includes a password recovery link in the URL. Use it to show a UI to the user where they can reset their password."
- After the redirect "prompt them for a new password and call `updateUser()`": `supabase.auth.updateUser({ password: new_password })`.
- Password-change hardening (dashboard options): "Require reauthentication when changing password" ("recently logged in" = "session was created within the last 24 hours"; `reauthenticate()` sends a nonce) and "Require current password when changing password" (`updateUser({ current_password, password })`). Source: password-security page.
- "The password reset ... URL needs to be configured in your redirect URLs." Use an exact path. Beach Day has no `/auth/reset` route: every email link goes to `https://<site>/auth/confirm?token_hash=...&type=email|recovery`, and `/auth/callback` is the Google PKCE return only (`redirect-urls-and-pkce.md`, `docs/architecture/auth.md` §6).

Beach Day: a reset link is a login. Whoever opens it is signed in (event `PASSWORD_RECOVERY`) with a normal session and can reach any page the role allows; the UI forces the new-password form, but the server rule is unchanged: the Agents page still needs `role = super_admin`. Consider turning on "Require reauthentication" and "Require current password" for password changes (to verify the Free-plan availability of both).

## Emails
- Default sender: "Supabase Auth will refuse to deliver messages to addresses that are not part of the project's team." Limit: "2 messages per hour" on every plan.
- "When you enable custom SMTP in the Dashboard, the email rate limit changes to 30 messages per hour. When you enable custom SMTP with the Management API, the limit stays at 2 messages per hour until you set `rate_limit_email_sent`." 
- "Both [custom SMTP and the Send Email hook] work on the Free Plan."

Beach Day: nobody but the lead can receive a sign-up or reset email until custom SMTP is configured. That is a setup step for the lead, and a new third party (an SMTP provider) that D-007 must mention.

## To verify
- Default minimum password length on a new project (not stated on the pages read).
- Whether "Require current password" and "Require reauthentication" work on the Free plan.
- Whether the confirmation and recovery email templates need `{{ .RedirectTo }}` instead of `{{ .SiteURL }}` for our `redirectTo` to take effect. The redirect-URLs page says "you may need to replace the `{{ .SiteURL }}` with `{{ .RedirectTo }}` in your email templates" (<https://supabase.com/docs/guides/auth/auth-email-templates>, not read in full).
