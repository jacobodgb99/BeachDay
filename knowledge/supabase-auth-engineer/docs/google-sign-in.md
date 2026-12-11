# Continue with Google (Supabase Auth + Google Identity)

Sources (fetched 2026-12-11):
- Supabase, Login with Google: <https://supabase.com/docs/guides/auth/social-sign-in/auth-google> (the old `/auth/social-login/auth-google` address redirects here)
- Supabase, identity linking and identities: <https://supabase.com/docs/guides/auth/auth-identity-linking>, <https://supabase.com/docs/guides/auth/identities>
- Google, OAuth 2.0 for web server applications (redirect URI validation rules): <https://developers.google.com/identity/protocols/oauth2/web-server>
- Google, OpenID Connect (ID token claims): <https://developers.google.com/identity/protocols/oauth2/openid-connect>
- Google, using OAuth 2.0 to access Google APIs (publishing status "Testing"): <https://developers.google.com/identity/protocols/oauth2>
- Google, Sign in with Google branding guidelines: <https://developers.google.com/identity/branding-guidelines>
- supabase-js `signInWithOAuth` (text from <https://supabase.com/llms/js.txt>): <https://supabase.com/docs/reference/javascript/auth-signinwithoauth>

## How the flow runs (Beach Day)
Browser (our site) -> `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })` -> top-level navigation to `https://<ref>.supabase.co/auth/v1/authorize` -> Google consent -> `https://<ref>.supabase.co/auth/v1/callback` -> back to `redirectTo` with `?code=` (PKCE) -> `exchangeCodeForSession` / automatic detection. Google never talks to our site or to Netlify; the Google client secret lives only in the Supabase dashboard.

- Supabase: "`signInWithOAuth`... works by redirecting your application to the provider's authorization screen, before bringing back the user to your app." "In the browser, `signInWithOAuth` automatically redirects to the OAuth provider's authentication endpoint, which then redirects to your endpoint."
- "For an implicit flow, that's all you need to do ... For a PKCE flow ... provide a `redirectTo` URL which points to a callback route. Add this URL to your redirect allowlist. If the URL isn't allowed, Supabase Auth ignores it and redirects elsewhere, usually to your Site URL."
- Which flow the browser client uses by default is in `redirect-urls-and-pkce.md`: **implicit unless `flowType: 'pkce'` is set**.

## Google Cloud setup (what the lead does outside the code)
From the Supabase page ("Project setup", Web):
1. "Create a new OAuth client ID and choose **Web application** for the application type."
2. "Under **Authorized JavaScript origins** add your application's URL. These should also be configured as the Site URL or redirect configuration in your project." "Add `http://localhost:<port>` while developing locally. Remember to remove this when your application goes into production."
3. "Under **Authorized redirect URIs** add your Supabase project's callback URL. Access it from the Google provider page on the Dashboard." (Form: `https://<project-ref>.supabase.co/auth/v1/callback`. The page gives `http://127.0.0.1:54321/auth/v1/callback` for local development.)
4. "Click `Create` and make sure you save the Client ID and Client Secret. Add these values to the Google provider page on the Dashboard."
- Scopes: "Supabase Auth needs a few scopes granting access to profile data": `openid` ("add manually"), `.../auth/userinfo.email` and `.../auth/userinfo.profile` ("added by default"). "If you add more scopes, especially those on the sensitive or restricted list your application might be subject to verification which may take a long time." Beach Day asks for no other scope.
- Consent screen: "It's strongly recommended you set up a custom domain and optionally verify your brand information with Google, as this makes phishing attempts easier to spot by your users." "If you don't set this up, users will see `<project-id>.supabase.co`". Brand verification "may take a few business days".

Google's redirect URI rules (applies to the Supabase callback URI you register at Google, not to our own `redirectTo`):
- "Redirect URIs must use the HTTPS scheme, not plain HTTP. Localhost URIs ... are exempt from this rule."
- "Redirect URIs cannot contain the fragment component." "Redirect URIs cannot contain open redirects."
- Redirect URIs "cannot contain certain characters including: Wildcard characters (`'*'`)". Google has no wildcard redirect URIs; wildcards exist only in Supabase's own allow-list.

Publishing status: "A Google Cloud Platform project with an OAuth consent screen configured for an external user type and a publishing status of "Testing" is issued a refresh token expiring in 7 days, unless the only OAuth scopes requested are a subset of name, email address, and user profile (through the userinfo.email, userinfo.profile, openid scopes ...)". Beach Day requests only those scopes, so the 7-day refresh-token limit does not apply to Google's own tokens. To verify: whether an app left in "Testing" still limits sign-in to listed test users (Google's consent-screen help, not read). If it does, the lead must publish the consent screen ("In production") before the public can use Google sign-in.

## Account linking with the same email
- "Supabase Auth automatically links identities with the same email address to a single user." When a new user signs in with OAuth, "Auth looks for an existing user with the same email address. If it finds one, it links the new identity to that user."
- "Linking an identity to a user with an unverified email address could lead to pre-account takeover attacks. To prevent this, when Auth can link a new identity to an existing user, it removes any other unconfirmed identities linked to that user."
- Manual linking (`linkIdentity({ provider: 'google' })`) is "beta" and needs "Enable Manual Linking" in the dashboard. "To unlink an identity, the user must be signed in and have at least two linked identities."
- Google says: "Don't use the `email` field as a unique identifier for a user. Always use the `sub` field." Supabase links by email, so a Google account whose email address belongs to an existing password account is merged into that account. Beach Day keeps **Confirm email** on so the password side of any merge is a confirmed address. The profile row is keyed by `auth.users.id`, never by email.

Beach Day: after a Google sign-in the profile exists (same trigger, role `user`), so the lead promotes their account once in the SQL editor whichever way they signed up first. Because identities merge by email, promoting the account covers both ways of signing in.

## Button and copy (for Wren and Remy; quotes from Google's branding guidelines)
- "Following these guidelines on displaying the Sign in with Google button is required for app verification."
- Text: "we recommend the call-to-action text "Sign in with Google", "Sign up with Google", or "Continue with Google". Localization of this text ... is permitted and encouraged".
- "The button must always include the standard color for the Google "G"." "Regardless of the text, you can't change the size or color of the Google "G" logo."
- Light theme: "Fill: #FFFFFF Stroke: #747775 | 1px | inside Font: #1F1F1F | Google Sans Medium | 14/20". Dark: "Fill: #131314 Stroke: #8E918F". Neutral: "Fill: #F2F2F2 Stroke: No stroke".
- "The Sign in with Google button should be displayed at least as prominently as other third-party sign-in options."
- Google recommends its own SDK button ("Google Identity Services SDKs ... always adheres to the most recent Google branding guidelines") but that is the One Tap / ID-token path; our redirect flow uses a custom or downloaded button and must follow the custom-button rules above.

## Alternative not used: Google One Tap / `signInWithIdToken`
Supabase also supports "Google's pre-built solutions such as personalized sign-in buttons, One Tap". That loads Google scripts and needs `script-src` and `frame-src` entries in our CSP. The redirect flow needs only top-level navigation and keeps the CSP tight. Not adopted.

## To verify
- Brand verification and consent-screen publishing for an external app (lead's task); lead time "a few business days".
- Whether a custom Supabase domain is worth it (Pro feature, plan not checked).
- Installed-PWA behaviour of the OAuth redirects (Pip's note `mobile-pwa-expert/docs/auth-in-installed-pwas.md`, in progress at the time of writing).
