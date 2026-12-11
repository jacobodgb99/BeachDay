# Auth rate limits, email delivery, Free plan limits and MFA

Sources (fetched 2026-12-11):
- Auth rate limits: <https://supabase.com/docs/guides/auth/rate-limits>
- Custom SMTP: <https://supabase.com/docs/guides/auth/auth-smtp>
- Production checklist: <https://supabase.com/docs/guides/deployment/going-into-prod>
- MAU billing: <https://supabase.com/docs/guides/platform/manage-your-usage/monthly-active-users>
- Billing FAQ: <https://supabase.com/docs/guides/platform/billing-faq>
- Multi-factor authentication: <https://supabase.com/docs/guides/auth/auth-mfa>, TOTP: <https://supabase.com/docs/guides/auth/auth-mfa/totp>
- CAPTCHA: <https://supabase.com/docs/guides/auth/auth-captcha>
- OWASP Forgot Password Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html>

## Auth rate limits (table on the rate-limits page)
| Operation | Limited by | Default |
|---|---|---|
| Emails sent by Supabase Auth | project | "2 emails per hour with the built-in email provider, on every plan"; configurable with custom SMTP |
| Sign-ups and sign-ins (`/auth/v1/signup`, `/recover`, `/resend`, `/magiclink`, `/otp`, `/user`) | IP address | "30 requests per 5 minutes, with bursts up to 30 requests" |
| Signup confirmation request, password reset request (same user) | user | "60 seconds window before a new request is allowed for the same user" |
| Verification (`/auth/v1/verify`) | IP address | "30 requests per 5 minutes" |
| Token endpoint (`/auth/v1/token`: password, refresh, ID token, PKCE) | IP address | "150 requests per 5 minutes, with bursts up to 30 requests" |
| MFA challenge or verify | IP address | "15 requests per minute, with bursts up to 30 requests" (not customizable) |
- "Endpoint operations limited by IP address use a token bucket algorithm." "Sustained requests above the rate limit are denied with a **429 Too Many Requests** error."
- The browser talks to Supabase directly, so IP limits count each visitor's own IP. If sign-in were proxied through a Netlify Function, every user would share one egress IP; the page offers IP forwarding but "Requests must use a secret API key". Another reason Beach Day signs in from the browser and never proxies it.
- The credential-stuffing control is therefore Supabase's token-endpoint limit plus a strong password policy; our Functions never see passwords.
- The production checklist page lists older numbers for some endpoints (for example token refresh "1800 requests per hour", verification "360 requests per hour"). The dedicated rate-limits page is newer and more detailed; this note follows it. To verify the values in the project's own dashboard (Authentication > Rate Limits).

## Email (custom SMTP is required)
- "Unless you configure a custom SMTP server for your project, Supabase Auth will refuse to deliver messages to addresses that are not part of the project's team." Default limit "2 messages per hour. This limit is the same on every plan, so upgrading your plan doesn't raise it."
- Custom SMTP "work[s] on the Free Plan". After enabling it in the Dashboard the limit becomes 30 messages per hour; "When you enable custom SMTP with the Management API, the limit stays at 2 messages per hour until you set `rate_limit_email_sent`."
- Production checklist: "The default rate limit for auth emails when using a custom SMTP provider is *30 new users per hour*." Set the OTP and link expiry to "3600 seconds (1 hour) or lower".
- OWASP, forgot password: "Implement protections against excessive automated submissions such as rate-limiting on a per-account basis, requiring a CAPTCHA, or other controls. Otherwise an attacker could make thousands of password reset requests per hour for a given account". Supabase's per-user 60-second window is the per-account control.
- Beach Day: 30 per hour caps public sign-ups and resets at 30 emails an hour on the default custom-SMTP setting. Fine for a small app, raised in the dashboard if needed.

## Free plan facts relevant to Auth
- MAU quota: the MAU page's quota table lists Free at "50,000" monthly active users. "You are charged for the number of distinct users who sign in or refresh their token during the billing cycle".
- Pausing: "We may pause applications on the Free Plan that exhibit low activity in a 7-day period to save on server resources. You can restore paused projects from the Supabase dashboard. Upgrade to Pro to guarantee that we won't pause your project for inactivity."
- Beach Day: a paused project makes sign-in and the profile read fail. The Functions fail closed (503), the console is unavailable, the public beach app keeps working (it never calls Supabase). The lead restores the project in the dashboard. A visit to the console, or a weekly keep-alive request, may count as activity; what counts as "low activity" is not defined on the page (to verify). A keep-alive must not use a secret key.
- Session limits, leaked-password protection and a custom domain are Pro features per the pages read (sessions page: "only available on Pro Plans and up"; password security: "Pro Plan and above").
- Billing FAQ: "Paused projects do not count towards your quota", "we do not charge for paused projects".

## MFA (TOTP) for super_admin: an option for the lead
- "It is considered a best practice to use MFA for your applications." "TOTP MFA API is free to use and is enabled on all Supabase projects by default."
- Flow: a session at `aal1` calls enroll, the user scans a QR code, challenge and verify "upgrade the session to AAL2". At sign-in the app calls `getAuthenticatorAssuranceLevel()`; `currentLevel: aal1` with `nextLevel: aal2` means the user has a factor and must verify it.
- "Adding MFA to your app's UI does not in-and-of-itself offer a higher level of security to your users. You also need to enforce the MFA rules in your application's database, APIs, and server-side rendering." In Beach Day the guard would require `aal === 'aal2'` for `super_admin` (and the DB policy could use `(select auth.jwt()->>'aal') = 'aal2'`).
- "Unenrolling a factor will downgrade the assurance level from `aal2` to `aal1` only after the refresh interval has lapsed." The `aal2` claim can be stale for as long as an access token lives.
- MFA challenge and verify are limited to 15 requests per minute per IP (table above).
- Google sign-in tokens are `aal1` by default; MFA on top of Google sign-in works with the same enroll/verify calls (to verify in a real project).
- A changed guard (require `aal2`) is a one-line addition to `examples/02-function-guard-jwt/guard.ts`; not added until the lead decides (plan question 2).

## To verify
- What Supabase counts as "low activity" for pausing.
- Whether the Management API or the Dashboard is the right way to raise the email limit after enabling custom SMTP.
- Free-plan availability of the Before User Created hook (the hooks page lists "Free, Pro").
