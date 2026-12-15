---
description: "Add Continue with Google to Beach Day through Supabase: the Google Cloud OAuth client and its redirect URI, signInWithOAuth with PKCE, the redirect allow-list, account linking, installed-PWA caveats and the Google button rules. Use when configuring, building, designing or reviewing Google sign-in or any OAuth redirect."
---

# Continue with Google through Supabase (A3)

Owner: supabase-auth-engineer. Shared by: security-expert, ux-designer-apple-hig, mobile-pwa-expert, frontend-engineer.

Status: part of D-007 (Accepted 2026-12-14). Google's client secret lives only in the Supabase dashboard, never in the repo, Netlify variables or the browser.

## Setup the lead does (Google Cloud and Supabase)
Source: <https://supabase.com/docs/guides/auth/social-login/auth-google>
1. In the Google Auth Platform console create an OAuth client of type **Web application**.
2. **Authorized JavaScript origins**: the app's origin (for example `https://<site>.netlify.app`). Localhost belongs only in a separate development project, never in production.
3. **Authorized redirect URIs**: the callback URL shown on the Supabase Google provider page (`https://<ref>.supabase.co/auth/v1/callback`). It is Supabase's address, not ours.
4. Paste the Client ID and Client Secret into the Supabase dashboard (Providers, Google).
5. Set up the consent screen (name, logo, privacy policy and terms links). Brand verification "may take a few business days".
6. In Supabase set the Site URL and add the exact production redirect URL to Redirect URLs. Source: <https://supabase.com/docs/guides/auth/redirect-urls>

## The call
```ts
await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/auth/callback` } })
```
- In a browser it redirects by itself. The trip is our origin, `<ref>.supabase.co`, Google, back to our origin, all as top-level navigations.
- If `redirectTo` isn't allow-listed, Supabase ignores it and uses the Site URL.
- **Set `flowType: 'pkce'`** on the client. supabase-js defaults to the implicit flow, which returns tokens in the URL fragment (`supabase-auth`). With PKCE the callback gets `?code=`, valid 5 minutes and single use, and `exchangeCodeForSession(code)` completes it. Source: <https://supabase.com/docs/guides/auth/sessions/pkce-flow>
- The PKCE code verifier is stored by the client in the browser context that started the flow. A link opened in another browser or the installed app can't finish it (Pip's note in `knowledge/mobile-pwa-expert/`; **to verify** per platform).

## Linking and abuse
- Supabase "automatically links identities with the same email address to a single user". Keep "Confirm email" on, so that nobody can attach an unverified password sign-up to someone else's address (our design reasoning, Ward reviews). Source: <https://supabase.com/docs/guides/auth/auth-identity-linking>
- A Google sign-in creates the `profiles` row through the same trigger, always as `'user'` (`supabase-row-level-security`).
- Redirect URLs are exactly `<origin>/auth/callback` (this Google return) and `<origin>/auth/confirm` (email links). No wildcard of any kind, not even a single `*`, and no Deploy Preview or localhost entry: a `**--site.netlify.app/**` pattern is an open redirect to any host (`docs/security/console-rules.md` §9). Supabase itself recommends exact URLs in production.

## Button and flow
- Follow Google's Sign-In branding guidelines for the button (logo, colours, wording): <https://developers.google.com/identity/branding-guidelines>. Wren cites the exact rules in `docs/design/ux/auth-flows.md`.
- Same sign-in rules as the password form: 44 pt target, visible label, reachable by keyboard, and a clear error when the popup or redirect is cancelled.
