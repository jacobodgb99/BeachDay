# Authentication for the console (OWASP), adapted to Supabase Auth

> **Status: partly superseded.** Under [D-007](../../../docs/decisions.md) (**Proposed**, not accepted) Supabase Auth stores passwords and signs people in, and the console's own scrypt password gate goes away. The password-storage section below is kept as **history**, for the accepted design that stands until the lead accepts D-007 (doc 04 §5.2.1). The authentication rules after it still apply. The runnable example that went with the old gate (`examples/01-password-and-session`) has been replaced by `examples/01-approve-gate`.

Sources:
- OWASP Authentication Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html>
- OWASP Password Storage Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html>
- Supabase password security: <https://supabase.com/docs/guides/auth/password-security> · Rate limits: <https://supabase.com/docs/guides/auth/rate-limits>
- Supabase sources for what follows: `knowledge/supabase-auth-engineer/docs/` (Juno's notes, written by Kit)

## What still applies (OWASP Authentication cheat sheet), and who does it now
| OWASP theme (quote) | With Supabase Auth |
|---|---|
| Generic errors: "an application must respond with a generic error message regardless of whether" the user or password was wrong, for "login, password reset, or password recovery". | Supabase: `resetPasswordForEmail()` "doesn't reveal whether an account exists". Wren's copy never does either ("If an account exists for that email, we've sent a link."). Sign-up with "Confirm email" on returns an obfuscated user for an existing address. |
| "Protect against automated attacks" (throttling, CAPTCHA). | Supabase's per-IP limits replace our lockout: sign-ups and sign-ins 30 per 5 min; token endpoint 150 per 5 min. Our Functions never see a password. CAPTCHA is a lead decision (plan §5 Q3). |
| "Require Re-authentication for Sensitive Features": "an attacker may get temporary physical access to a user's browser or steal their session ID to take over the user's session." | **Approve** requires a sign-in within 600 s, read from `amr` timestamps (console rules §1.3, `examples/01-approve-gate`). |
| "Re-authentication After Risk Events … Account Recovery: After users reset their passwords". Mechanisms: "MFA", "Bound Authenticators … such as the current password or a passkey". | A `recovery` sign-in does **not** count as re-auth for Approve. TOTP (`aal2`) for `super_admin` is recommended (lead decision). |
| Allow paste and password managers. | WCAG 2.2 SC 3.3.8 in Wren's flows (`docs/design/ux/auth-flows.md`). |
| Log failures without the secret. | Logs redact `authorization`. Tokens are never logged (console rules §7). |

Password strength is set in the Supabase dashboard. Supabase: "Anything less than 8 characters is not recommended". "Leaked password protection is available on the Pro Plan and above", so it isn't on Free.

## History: the scrypt password gate (accepted until D-007 is accepted; do not build)
- OWASP: "Use Argon2id with a minimum configuration of 19 MiB of memory, an iteration count of 2, and 1 degree of parallelism." "If Argon2id is not available, use scrypt with a minimum CPU/memory cost parameter of (2^17), a minimum block size of 8 (1024 bytes), and a parallelization parameter of 1." "A unique salt must be added to each password."
- The old design: scrypt N = 2^17, r = 8, p = 1, 16-byte salt, 64-byte key, `maxmem` 256 MiB (Node's 32 MiB default throws), stored as `CONSOLE_PASSWORD_HASH`, compared with `timingSafeEqual`, a 5/min rule on `/api/session` and a Blobs lockout. With D-007, `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, `/api/session` and the lockout are removed.
