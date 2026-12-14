# Security docs

Owner: security-expert (Ward), who holds the release veto. These files describe the **proposed** Supabase Auth design ([D-007](../decisions.md#d-007-supabase-auth-replaces-the-console-password-gate), not accepted) and the console rules that hold under any sign-in design.

| File | What |
|---|---|
| [`threat-model.md`](threat-model.md) | Assets, trust boundaries, threats TH-01 to TH-22 with mitigations, residual risk and test ids (`AUTH-*` in doc 05, `SEC-*` defined there), plus the answers to routed questions |
| [`console-rules.md`](console-rules.md) | The rules the build must follow: Approve checks and re-auth, the request guard, the allow-list, GitHub tokens and the job MAC, the import boundary, env vars and the `dist/` scan, logging, rate limits, redirects, the console's origin, and the release preconditions |
| `reviews/` | Dated security reviews with a go or no-go (the first is T11 of the design phase) |

Runnable proofs live in `knowledge/security-expert/examples/` (01 Approve gate and job MAC, 02 request guard, 03 allow-list, scans and import boundary). Facts read from the Supabase Auth server's source: `knowledge/security-expert/docs/supabase-auth-server-facts.md`.

Agents can't change this folder through the console (it is on the deny list). It changes through git, with Ward.
