# Supabase Auth overview and API keys

Sources (fetched 2026-12-11, markdown versions of the pages):
- Auth overview: <https://supabase.com/docs/guides/auth>
- API keys (the old `/docs/guides/api/api-keys` address redirects here): <https://supabase.com/docs/guides/getting-started/api-keys>
- JWT signing keys: <https://supabase.com/docs/guides/auth/signing-keys>

Lines starting "Beach Day:" apply a source to this project; they are not quotes. Status of the design: Supabase Auth replaces the console password gate under D-007, **Accepted 2026-12-14** (see `docs/decisions.md`). The lead's questions on MFA, a separate console origin, sign-up on or off and password length stay open.

## What Supabase Auth is (quotes)
- "Supabase Auth uses JSON Web Tokens (JWTs) for authentication." "Auth integrates with Supabase's database features, making it easy to use Row Level Security (RLS) for authorization."
- "Auth uses your project's Postgres database under the hood, storing user data and other Auth information in a special schema. You can connect this data to your own tables using triggers and foreign key references."
- "**Authentication** means checking that a user is who they say they are. **Authorization** means checking what resources a user is allowed to access."

Beach Day: authentication is Supabase's job. Authorization (who may open the Agents page, chat or Approve) is ours: one `public.profiles.role` column, enforced by RLS in the database and by `requireSuperAdmin` in every Function.

## Keys: publishable, secret, legacy
| Key | Format | Quote |
|---|---|---|
| Publishable | `sb_publishable_...` | "Safe to expose online: web page, mobile or desktop app, GitHub actions, CLIs, source code." |
| Secret | `sb_secret_...` | "They provide full access to your project's data, bypassing Row Level Security." |
| `anon`, `service_role` | long-lived JWTs | "Legacy version of publishable keys." / "Legacy version of secret keys." |

- "Publishable and secret keys are short strings, not JWTs. If a tool, tutorial, or AI assistant tells you to copy a long key that begins with `eyJ`, it was written for the legacy keys."
- "Deprecation: Supabase is deprecating the `anon` and `service_role` keys in early 2027." Creating new keys "doesn't revoke your legacy keys. Both key systems work at the same time" until you disable them in Settings > API Keys.
- "Your application authenticates with the publishable key while your user authenticates separately through Supabase Auth with their own JWT." Publishable key and no signed-in user maps to Postgres role `anon`; with a signed-in user it maps to `authenticated`; a secret key maps to `service_role`.
- "Policies never apply to a secret key, because `service_role` has the `BYPASSRLS` attribute."
- "A secret key bypasses RLS only when the request carries no user access token." (Rows Level Security page, "Bypassing Row Level Security".)
- What a publishable key does not protect against: "Static or dynamic code analysis and reverse engineering attempts", the browser network inspector, "Cross-site request forgery, cross-site scripting, phishing attacks". Its protection is RLS: "confirm that: You have enabled Row Level Security on all tables."
- "Send publishable and secret keys on the `apikey` header, not on `Authorization: Bearer`." The user's access token goes in `Authorization: Bearer`.
- Where a secret key must never appear: "A web page, a public document, source code, or a bundled mobile, desktop, or CLI package." and "A browser, even on `localhost`."

Beach Day rules that follow (D-007, Accepted; plan §3):
1. The only Supabase values in the project are `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Both are public by design. Functions read the same two values.
2. No secret key, no `service_role` key, no JWT secret exists anywhere (Netlify env, code, CI). Functions fail closed if one is present (`examples/02-function-guard-jwt`). The `dist/` scan fails on `sb_secret_` and on JWTs with `"role":"service_role"` (Ward's example 03).
3. The lead disables the legacy `anon` and `service_role` keys in the dashboard after creating the publishable key, so a legacy `service_role` JWT does not exist to leak. Supabase's own caution: the legacy keys "had 10-year expiry duration".
4. Without a secret key we cannot call `auth.admin.*` (set `app_metadata`, delete users, ban). The lead does those in the dashboard. This is intended: it removes the most dangerous credential from Netlify, where on the Free plan every env var is visible to builds (D-004).

## Where the project URL and project ref appear
- Issuer in tokens: `https://<project-ref>.supabase.co/auth/v1` (JWT claims reference, below).
- Public keys: `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json`.
- Google OAuth callback: `https://<project-ref>.supabase.co/auth/v1/callback` (see `google-sign-in.md`).
- CSP `connect-src` must list `https://<project-ref>.supabase.co` (Ellis and Penny own docs/03 §5).

## To verify
- Whether the project will get a custom domain for Auth (Pro feature in Supabase's docs: <https://supabase.com/docs/guides/platform/custom-domains>, plan not checked). Without one the Google consent screen shows `<project-id>.supabase.co`.
