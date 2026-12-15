// Auth contract for the Agent Console (D-007). Source of truth: docs/architecture/auth.md §2.
// Owner: software-architect (Ellis). Implemented by:
//   - netlify/functions/_lib/supabase-auth.ts (Juno): a function of type VerifyAccessToken
//   - netlify/functions/_lib/auth.ts (Otto): a function of type RequireSuperAdmin
// Types only. Functions import this file with `import type` (console rules §5).
// This file is on the console allow-list's DENY list (doc 04 §5.4): it changes through git, with Ward's review.

/** The only two roles. Stored in public.profiles.role, never in a token or user_metadata. */
export type Role = "user" | "super_admin";

/** What the guard knows after a request passed every check. */
export interface VerifiedCaller {
  readonly userId: string;        // JWT `sub` (uuid) = auth.users.id = profiles.id
  readonly sessionId: string;     // JWT `session_id` (uuid, never the nil uuid)
  readonly role: Role;            // read from public.profiles with the caller's own token
  readonly aal: "aal1" | "aal2";  // JWT `aal`
  readonly lastSignInAt: number;  // latest amr[].timestamp among REAUTH_METHODS (console rules §1.1), epoch seconds
  readonly expiresAt: number;     // JWT `exp`, epoch seconds
}

/** Refusals from the token and role checks. HTTP status in each comment. */
export type AuthFailureCode =
  | "no_token"          // 401: no `Authorization: Bearer …`
  | "invalid_token"     // 401: bad signature/alg/iss/aud/role/exp, or Auth server rejects it
  | "reauth_required"   // 401: Approve needs a sign-in within REAUTH_WINDOW_S (console rules §1.1)
  | "mfa_required"      // 401: Approve needs aal2, only if the lead turns MFA on (console rules §1.2)
  | "not_super_admin"   // 403: valid user, but not exactly one profile row with role super_admin
  | "auth_unavailable"  // 503: JWKS, Auth or Data API unreachable (e.g. paused project)
  | "misconfigured";    // 500: every env-guard failure (forbidden secret set, public pair missing or wrong)

/** Result of verifyAccessToken. A failure never carries a caller. */
export type AuthResult =
  | { readonly ok: true; readonly caller: VerifiedCaller }
  | { readonly ok: false; readonly status: 401 | 403 | 500 | 503; readonly code: AuthFailureCode };

/** How strict a route is. `approve` adds the Auth-server check and the re-auth window. */
export type GuardLevel = "standard" | "approve";

/** Refusals requireSuperAdmin makes itself, from request, env and deploy context, before any token work (console rules §1 #1–#3). */
export type GateFailureCode =
  | "job_mac_not_accepted" // 403: an `x-job-mac` header on any browser route (#1; Approve repeats it)
  | "not_production"       // 403: Approve outside context.deploy.context === "production" (#2, D-003)
  | "commits_disabled";    // 403: Approve while CONSOLE_COMMITS_ENABLED !== "true" (#3)

/** Required third argument at the `approve` level: the Function passes `context.deploy.context`. */
export interface ApproveGuardOptions {
  readonly deployContext: string;
}

/**
 * _lib/supabase-auth.ts (Juno): local token checks, profile read and, at `approve`, #4–#7 in that order.
 * Builds no Response. Implement as `export const verifyAccessToken: VerifyAccessToken = async (token, level) => …`.
 */
export type VerifyAccessToken = (token: string, level: GuardLevel) => Promise<AuthResult>;

/**
 * _lib/auth.ts (Otto): every Function except agent-run calls it first.
 * Env guard → request guard → (approve: #1–#3) → bearer header → verifyAccessToken → role.
 * Success returns the caller; a refusal returns a ready `{"error": code}` JSON Response with `Cache-Control: no-store`.
 * The `approve` overload requires ApproveGuardOptions, so a call without `{ deployContext }` doesn't compile.
 */
export interface RequireSuperAdmin {
  (req: Request, level: "standard"): Promise<VerifiedCaller | Response>;
  (req: Request, level: "approve", opts: ApproveGuardOptions): Promise<VerifiedCaller | Response>;
}

/** Identity stored with a queued job (Blobs `jobs/{id}`), MACed with JOB_HMAC_KEY (auth.md §8). */
export interface JobIdentity {
  readonly jobId: string;
  readonly userId: string;
  readonly role: "super_admin";   // only super_admin can enqueue
  readonly verifiedAt: number;    // epoch seconds, when /api/jobs verified token + role
  readonly mac: string;           // base64url HMAC-SHA256 over the four fields above (canonical JSON)
}
