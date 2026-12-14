# Redirect URLs, wildcards, PKCE and implicit flow

Sources (fetched 2026-12-11):
- Redirect URLs: <https://supabase.com/docs/guides/auth/redirect-urls>
- PKCE flow: <https://supabase.com/docs/guides/auth/sessions/pkce-flow>
- Implicit flow: <https://supabase.com/docs/guides/auth/sessions/implicit-flow>
- Password-based Auth (which flow is the default): <https://supabase.com/docs/guides/auth/passwords>
- Login with Google (the caution about `createClient`): <https://supabase.com/docs/guides/auth/social-sign-in/auth-google>
- supabase-js source, `@supabase/supabase-js` and `@supabase/auth-js` 2.120.0 (npm, installed 2026-12-11): `supabase-js/src/lib/constants.ts` and `auth-js/src/GoTrueClient.ts`
- RFC 7636 (PKCE): <https://www.rfc-editor.org/rfc/rfc7636>
- OWASP Unvalidated Redirects and Forwards Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Unvalidated_Redirects_and_Forwards_Cheat_Sheet.html>

## The allow-list
- "The URL in `redirectTo` should match the Redirect URLs list configuration. If `redirectTo` is missing or Supabase Auth doesn't allow it, Supabase Auth uses a fallback. For a request from a browser, the fallback is the root URL of the site that sent it, if that URL is allowed. Otherwise, it's your Site URL."
- "The Site URL ... is the fallback redirect URL when no allowed redirect URL applies. Change this from `http://localhost:3000` to your production URL ... This setting is critical for email confirmations and password resets."
- Applies to every flow that redirects: OAuth (`signInWithOAuth`), sign-up confirmation (`emailRedirectTo`), password reset (`resetPasswordForEmail`).
- "When authentication fails, the user will still be redirected to the redirect URL provided. However, the error details will be returned as query fragments in the URL." Our callback page must read `error` and `error_description` from the fragment and show our own wording, never print them as HTML.

## Wildcards (quotes from the table)
| Pattern | Meaning |
|---|---|
| `*` | "matches any sequence of non-separator characters" |
| `**` | "matches any sequence of characters" |
| `?` | "matches any single non-separator character" |
- "The separator characters in a URL are defined as `.` and `/`."
- `http://localhost:3000/*` matches `/foo` "but not `http://localhost:3000/foo/bar`"; `/**` matches both.
- "While the "globstar" (`**`) is useful for local development and preview URLs, we recommend setting the exact redirect URL path for your site URL in production."
- Supabase's Netlify example: set `SITE_URL` to the official site and add `http://localhost:3000/**` and `https://**--my_org.netlify.app/**` "for local development and deployment previews".

Beach Day (plan §3 item 8, question 4 for the lead): the production list holds exactly the callback URLs, which are exactly two (canonical routes, `docs/architecture/auth.md` §6): `https://<site>/auth/callback` (Google PKCE return only) and `https://<site>/auth/confirm` (every email link: `?token_hash=...&type=email|recovery`). No wildcard of any kind, not even a single `*`, and no `localhost` entry in production (local development uses a separate Supabase project) ("Remember to remove this when your application goes into production", Google page), and no Netlify Deploy Preview wildcard unless Ward accepts the risk: a preview host name is attacker-influenced if anyone can open a pull request or branch, and a token sent to it is a stolen login. `examples/03-redirect-allowlist/lint-allowlist.ts` flags every such entry (every wildcard, localhost, http, other origins).

## Which flow does `createClient` use? (answer: implicit, until you say otherwise)
- Docs, password page: "If you're using client-only code, the default flow depends upon the client library. The implicit flow is the default in JavaScript and Dart, and the PKCE flow is the default in Swift."
- Docs, Google page: "sign-in started with `createClient` from `@supabase/supabase-js` ... defaults to the implicit flow and stores the session in `localStorage`."
- Source, checked 2026-12-11 on `@supabase/supabase-js` 2.120.0: `DEFAULT_AUTH_OPTIONS = { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true, flowType: 'implicit' }`. The plan's baseline "uses PKCE" is therefore **only true if the code sets it**:

```ts
createClient(url, publishableKey, { auth: { flowType: 'pkce' } })
```
Beach Day: `src/auth/**` must set `flowType: 'pkce'` explicitly, and a unit test must read the options object so a refactor cannot drop it. (A runnable proof that the default is implicit needs no network: read `constants.ts` in the installed package.)

### What each flow puts in the URL
- Implicit: "https://yourapp.com/...#access_token=<...>&refresh_token=<...>&..." "The access and refresh tokens are contained in the URL fragment." "The implicit flow only works on the client. Web browsers do not send the URL fragment to the server by design."
- PKCE: "https://yourapp.com/...?code=<...>". "The `code` parameter is commonly known as the Auth Code and can be exchanged for an access token by calling `exchangeCodeForSession(code)`." "For security purposes, the code has a validity of 5 minutes and can only be exchanged for an access token once."
- RFC 7636: "OAuth 2.0 public clients utilizing the Authorization Code Grant are susceptible to the authorization code interception attack. This specification describes the attack as well as a technique to mitigate against the threat through the use of Proof Key for Code Exchange (PKCE)."
- With PKCE a leaked URL (history, a pasted link, a screenshot) carries a single-use code that is useless without the verifier kept in the browser that started the flow. With implicit it carries the live access and refresh token. That is Beach Day's reason for PKCE; Supabase's pages do not rank the two for client-only apps (to verify with Supabase if this matters in the decision record).
- "You may also configure the client library to automatically exchange it for a session after a successful redirect. This can be done by setting the `detectSessionInUrl` option to `true`." (PKCE page; `true` is the default.)
- Source (`GoTrueClient.ts`, 2.120.0): `_isPKCECallback` returns true only when the URL has a `code` **and** a code verifier is found in storage. A recovery link then emits `PASSWORD_RECOVERY` after the exchange (`redirectType === 'recovery' ? 'PASSWORD_RECOVERY' : 'SIGNED_IN'`). A URL with a `code` but no stored verifier is not treated as a callback, so a link opened in the wrong browser most likely produces no session and no event (to verify in a browser; the UI needs a "this link was opened somewhere else" state, Wren's flow).

### PKCE limits that affect an installed PWA (quotes)
- "The code verifier is created and stored locally when the Auth flow is first initiated. That means the code exchange must be initiated on the same browser and device where the flow was started."
- So an email link (sign-up confirmation, password reset) opened in a different browser or app than the one that requested it cannot be exchanged: the verifier is missing. In the supabase-js source the verifier lives in storage under `<storageKey>-code-verifier`, and the default `storageKey` is `sb-<first label of the project host>-auth-token` (`SupabaseClient.ts`).
- "If more than one PKCE flow is started on the same browser before either one completes (for example, `signInWithOAuth()` called in two tabs), the code verifier stored for the earlier flow is overwritten by the later one, and exchanging the first flow's code fails." The fix, `appendPkceFlowIdToRedirects`, is "currently experimental and requires explicit opt-in as the API may change without notice". Not adopted.
- iOS Home Screen apps and Safari do not necessarily share storage; that is Pip's note (`docs/auth-in-installed-pwas.md` in `knowledge/mobile-pwa-expert/`), so this note does not claim it.

### Email links without the verifier: the token-hash alternative
The passwords page describes a server-side "token exchange endpoint" (`/auth/confirm?token_hash=...&type=email`) that calls `verifyOtp`. It exists for server-side rendering and needs a server route plus changed email templates (`{{ .TokenHash }}`). Beach Day is static plus Functions (D-001) and keeps the code exchange in the browser. To verify: whether `verifyOtp({ token_hash, type })` run in the browser removes the same-browser requirement for confirmation links (the source suggests it does, because no verifier is involved; not tested here).

## Beach Day checklist
1. `flowType: 'pkce'`, `detectSessionInUrl: true`, `persistSession: true`, `autoRefreshToken: true` set explicitly in `src/auth/**`.
2. Redirect URLs: production callbacks only; Site URL = production origin.
3. OWASP: "Compare the parsed scheme, canonical host, and effective port against an explicit allowlist; constrain the path when only specific endpoints are permitted. Reject userinfo and ambiguous input ... Do not use raw prefix or suffix matching". `redirectTo` values come from constants, never from user input. A `next` value (where to go after sign-in) stays in the app and is checked with `safeNext` (`examples/03-redirect-allowlist`).
4. The callback page removes `code`, `error` and `error_description` from the address bar after use (`history.replaceState`) so they do not land in history or screenshots.
5. A service worker must never cache or answer the callback URL with `?code=` (Pip's note).
