# Supabase Auth: facts verified at the source for the threat model

Checked by Ward for T6 (Supabase Auth design, [D-007](../../../docs/decisions.md), Proposed at the time, **accepted** by the lead on 2026-12-14). Read 2026-12-11, written up 2026-12-14. These are about how the **Auth server** behaves, which the guide pages don't spell out. Source: the open-source Supabase Auth server (`supabase/auth`, branch `master` after release v2.199.0 of 2026-11-25, <https://github.com/supabase/auth>), raw files fetched from `raw.githubusercontent.com`. **The hosted service may run a different version**, so every fact below that matters to a control also has a live test id (`docs/security/threat-model.md`).

## 1. `amr` timestamps don't move on refresh (re-auth at Approve can rely on them)
- `internal/models/sessions.go`, `CalculateAALAndAMR`: every `amr` entry is built from the session's rows in `mfa_amr_claims`, `Timestamp: claim.UpdatedAt.Unix()`, newest first.
- `internal/models/amr.go`, `AddClaimToSession`: inserts a row per (session, method), and on conflict `DO UPDATE SET updated_at = ?` (now). It is called when a session is issued at sign-in (`internal/tokens/service.go`), and for MFA verification.
- The refresh path (`internal/tokens/service.go`, refresh-token grant) calls `GenerateAccessToken(… AuthenticationMethod: models.TokenRefresh …)`. `GenerateAccessToken` builds `amr` from `session.CalculateAALAndAMR` and passes `params.AuthenticationMethod` only to the custom access-token hook input. **No `mfa_amr_claims` row is written on refresh.** So a refreshed token keeps the original sign-in timestamp. (Kit's note says `token_refresh` "can appear". In this source it doesn't from a refresh, but the gate ignores it anyway.)
- Method names (`internal/models/factor.go`): `oauth`, `password`, `otp`, `totp`, `recovery`, `invite`, `sso/saml`, `magiclink`, `email/signup`, `email_change`, `token_refresh`, `anonymous`, `mfa/phone`, `mfa/webauthn`, `mfa/recovery_code`, `web3`, `oauth_provider/authorization_code`, `passkey`.
- A new sign-in creates a **new session** with its own `amr`. A TOTP verify inside an existing session upserts `totp` with a fresh timestamp, so a TOTP step-up counts as re-auth.
- Consequence: `examples/01-approve-gate` reads the latest timestamp among `password`, `oauth`, `totp`, `mfa/phone`, `mfa/webauthn` and `passkey`. Live check: **AUTH-APR-04 (live check 3)**.

## 2. `GET /auth/v1/user` rejects a signed-out session
- `internal/api/auth.go`, `maybeLoadUserOrSession`: loads the user by `sub` (missing user: 403 `user_not_found`). If `session_id` is present and not the nil UUID, it loads the session, and a missing session gives **403 `session_not_found`** ("Session from session_id claim in JWT does not exist"). `authenticateBearerToken` then rejects banned users (403 `user_banned`).
- Supabase's sessions guide: "When the user signs out, the sessions affected by the sign-out are removed from the database entirely." So after sign-out, `getUser(jwt)` fails while local JWT verification still passes until `exp`.
- **Without a `session_id` claim (or with the nil UUID) the session isn't checked at all.** So the Approve gate refuses tokens without a real `session_id` before calling the Auth server.
- Live check: **AUTH-APR-01 (live check 1)** (Ellis asked for it).

## 3. The `GET /user` rate limit
- `internal/api/api.go`: `r.Route("/user", …)`: `Get("/", api.UserGet)` has **no** `limitHandler`. Only `Put("/", …)` has `limiterOpts.User`.
- The rate-limits guide lists `/auth/v1/user` under the per-IP "30 requests per 5 minutes" bucket, which may mean `PUT` only, or an edge limit in front of the server. **To verify on a live project (SEC-01).**
- Either way, the design calls `getUser()` only at Approve, only after local verification and the `super_admin` profile read. So a stranger's forged tokens never reach it, and can't use up the lead's bucket.

## 4. The redirect allow-list: a `**` in the host is an open redirect (Ellis's question)
- `internal/utilities/request.go`, `IsRedirectURLValid`:
  1. A URL with the **same scheme, host and port as the Site URL is always allowed, whatever its path**. The exact-path entries only matter for other hosts.
  2. Then decimal-only hosts and non-loopback IPs are refused, and hosts must match `^[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?$`.
  3. Then each allow-list entry is a glob, `glob.MustCompile(uri, '.', '/')` (`internal/conf/configuration.go`, `github.com/gobwas/glob` v0.2.3), matched against the **whole URL string** minus the fragment.
- So `**` (any characters, separators included) can swallow the host, the path and the query. Proof, using the real `gobwas/glob` v0.2.3 with Go 1.24.7, in a reproduction of the function above (`true` = Supabase would redirect there):

```text
true  allow=[https://**--beach-day.netlify.app/**]  redirect=https://deploy-preview-7--beach-day.netlify.app/auth/callback
true  allow=[https://**--beach-day.netlify.app/**]  redirect=https://evil.example/x--beach-day.netlify.app/
true  allow=[https://**--beach-day.netlify.app/**]  redirect=https://evil.example/steal?x=--beach-day.netlify.app/
false allow=[https://*--beach-day.netlify.app/**]  redirect=https://evil.example/x--beach-day.netlify.app/
true  allow=[https://*--beach-day.netlify.app/**]  redirect=https://attacker-branch--beach-day.netlify.app/auth/callback
true  allow=[https://beach-day.example/auth/callback]  redirect=https://beach-day.example/anything/else
false allow=[https://beach-day.example/auth/callback]  redirect=https://beach-day.example.evil.example/auth/callback
true  allow=[http://localhost:5173/**]  redirect=http://localhost:5173/auth/callback
```

- **Verdict:** the pattern from Supabase's own Netlify example, `https://**--<site>.netlify.app/**`, is an **open redirect to any host**. Rows 2 and 3: `evil.example` receives the user and the `?code=` (PKCE) or the tokens (implicit flow).
- A single `*` keeps the match inside one host label (row 4). It still admits **any** branch-deploy host (row 5), and anyone who can push a branch, or open a PR if previews build for forks, controls that host.
- Hence the rules: no wildcard of any kind in the production Redirect URLs (Juno's `lint-allowlist.ts` flags them), and no Deploy Preview entries.
- PKCE limits the damage (a stolen code is useless without the verifier in the victim's browser), but it isn't a reason to allow the pattern.
- Row 6 means any path on our own origin can receive a code. The rule for every page on the origin follows: no open redirects, and `Referrer-Policy` (`strict-origin-when-cross-origin`, `no-referrer` on `/auth/*`) so a `?code=` never leaves in a `Referer`.

How to reproduce: in an empty folder, `go mod init globtest` and `go get github.com/gobwas/glob@v0.2.3`, then run this `main.go` with `go run .`. It needs Go and one module download, so it isn't in `knowledge/run-all-examples.sh`.

```go
// Reproduces the allow-list part of supabase/auth internal/utilities/request.go IsRedirectURLValid
// (master, fetched 2026-12-11): globs compiled with glob.MustCompile(uri, '.', '/') (internal/conf/configuration.go)
// and matched against the full redirect URL minus its fragment. The Site URL same-host shortcut is included.
package main

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"

	"github.com/gobwas/glob"
)

var regularHostname = regexp.MustCompile("^[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?$")

func valid(site string, allow []string, redirect string) bool {
	base, _ := url.Parse(site)
	ref, err := url.Parse(redirect)
	if err != nil {
		return false
	}
	if base.Hostname() == ref.Hostname() && base.Scheme == ref.Scheme && base.Port() == ref.Port() {
		return true // same host as Site URL: any path
	}
	if !regularHostname.MatchString(ref.Hostname()) {
		return false
	}
	m, _, _ := strings.Cut(redirect, "#")
	for _, p := range allow {
		if glob.MustCompile(p, '.', '/').Match(m) {
			return true
		}
	}
	return false
}

func main() {
	site := "https://beach-day.example"
	cases := []struct{ allow []string; url string }{
		{[]string{"https://**--beach-day.netlify.app/**"}, "https://deploy-preview-7--beach-day.netlify.app/auth/callback"},
		{[]string{"https://**--beach-day.netlify.app/**"}, "https://evil.example/x--beach-day.netlify.app/"},
		{[]string{"https://**--beach-day.netlify.app/**"}, "https://evil.example/steal?x=--beach-day.netlify.app/"},
		{[]string{"https://*--beach-day.netlify.app/**"}, "https://evil.example/x--beach-day.netlify.app/"},
		{[]string{"https://*--beach-day.netlify.app/**"}, "https://attacker-branch--beach-day.netlify.app/auth/callback"},
		{[]string{"https://beach-day.example/auth/callback"}, "https://beach-day.example/anything/else"},
		{[]string{"https://beach-day.example/auth/callback"}, "https://beach-day.example.evil.example/auth/callback"},
		{[]string{"http://localhost:5173/**"}, "http://localhost:5173/auth/callback"},
	}
	for _, c := range cases {
		fmt.Printf("%-5v allow=%v  redirect=%s\n", valid(site, c.allow, c.url), c.allow, c.url)
	}
}
```

## 5. Things still to verify on a live project
AUTH-APR-01 (live check 1) (`session_not_found` after sign-out), AUTH-APR-04 (live check 3) (`amr` stable across refresh), SEC-01 (`GET /user` limit), AUTH-API-06 (live check 2) (whether `aud` is a string or an array). Also the hosted Auth version and whether the dashboard's redirect matching equals the source above (SEC-02).
