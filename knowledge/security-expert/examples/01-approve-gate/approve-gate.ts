// The extra checks for POST /api/proposals/{id}/approve (docs/security/console-rules.md §1), on top of the standard guard
// (bearer token verified locally: ES256, iss, aud, role, exp; then profiles.role === 'super_admin' read with the
// caller's own token). Supabase Auth, D-007 (Accepted 2026-12-14). No dependencies: node:crypto only.
//
// Order: cheap local refusals first (no network), then the Auth-server call, then the proposal checks.
import { createHash, timingSafeEqual } from "node:crypto";
import { validateProposal } from "../03-path-allowlist-and-secret-scan/allowlist.ts";

/** Recent sign-in window for Approve (Ward's decision, console rules §1.3). */
export const REAUTH_WINDOW_S = 600;
/** Clock skew allowed for a sign-in timestamp that is slightly in the future. */
export const SKEW_S = 30;
/**
 * amr methods that count as "signed in again" (names from supabase/auth internal/models/factor.go).
 * NOT counted: token_refresh, recovery, otp, magiclink, email/signup, invite, email_change, anonymous,
 * mfa/recovery_code. OWASP asks for re-authentication AFTER account recovery, so a reset link is not re-auth.
 */
export const REAUTH_METHODS = new Set(["password", "oauth", "totp", "mfa/phone", "mfa/webauthn", "passkey"]);
export const MIN_CREDITS = 30; // D-004: refuse to approve below 30 credits
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NIL_UUID = "00000000-0000-0000-0000-000000000000";

/** The verified access-token claims the standard guard hands over. */
export interface VerifiedClaims { sub: string; session_id?: unknown; aal?: unknown; amr?: unknown; exp: number }
export interface ProposalFile { path: string; action: "create" | "update" | "delete"; content?: string }
export interface StoredProposal { id: string; baseSha: string; status: string; files: ProposalFile[] }
/** What GET /auth/v1/user (supabase.auth.getUser(jwt)) returned, or that the network failed. */
export type AuthServerResult = { status: number; body?: unknown } | { networkError: true };

export type GateResult =
  | { ok: true; audit: { userId: string; sessionId: string; proposalId: string; diffHash: string; signedInAt: number } }
  | { ok: false; status: 401 | 403 | 409 | 422 | 503; code: string };
const no = (status: 401 | 403 | 409 | 422 | 503, code: string): GateResult => ({ ok: false, status, code });

/** Latest sign-in time from amr, counting only REAUTH_METHODS. null if there is none. */
export function lastSignInAt(amr: unknown): number | null {
  if (!Array.isArray(amr)) return null;
  let best: number | null = null;
  for (const e of amr) {
    if (!e || typeof e !== "object") continue;          // legacy string form ["password"] has no timestamp: ignored
    const { method, timestamp } = e as { method?: unknown; timestamp?: unknown };
    if (typeof method !== "string" || !REAUTH_METHODS.has(method)) continue;
    if (typeof timestamp !== "number" || !Number.isInteger(timestamp)) continue;
    if (best === null || timestamp > best) best = timestamp;
  }
  return best;
}

/** SHA-256 over a canonical form of exactly what the reviewer saw: id, base commit and every file's path, action, content. */
export function diffHash(p: Pick<StoredProposal, "id" | "baseSha" | "files">): string {
  const files = [...p.files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)).map(f => [f.path, f.action,
    f.action === "delete" ? null : createHash("sha256").update(f.content ?? "", "utf8").digest("hex")]);
  return createHash("sha256").update(JSON.stringify(["beachday-proposal-v1", p.id, p.baseSha, files]), "utf8").digest("hex");
}

export interface ApproveInput {
  deployContext: string | undefined;                     // Netlify context.deploy.context
  env: Record<string, string | undefined>;
  headers: Headers;
  claims: VerifiedClaims;
  requireAal2: boolean;                                  // the lead's MFA decision (plan §5 Q2)
  getUser: () => Promise<AuthServerResult>;              // GET /auth/v1/user with the SAME bearer token
  creditsLeft: number | null;                            // estimate; null = unknown
  proposal: StoredProposal;                              // strong read from Blobs
  submittedDiffHash: unknown;                            // from the request body: the hash the review screen showed
  now: number;                                           // epoch seconds
}

export async function approveGate(i: ApproveInput): Promise<GateResult> {
  // 1. Only the human, from the browser: a job MAC is never authority here (auth.md §8).
  if (i.headers.has("x-job-mac")) return no(403, "job_mac_not_accepted");
  // 2. D-003: production deploy only. Deploy Previews see the same env vars on Free (D-004).
  if (i.deployContext !== "production") return no(403, "not_production");
  // 3. Kill switch: commits only when the lead set it to exactly "true".
  if (i.env.CONSOLE_COMMITS_ENABLED !== "true") return no(403, "commits_disabled");
  // 4. The Auth server only checks the session when session_id is set and not the nil UUID (auth internal/api/auth.go).
  const sid = i.claims.session_id;
  if (typeof sid !== "string" || !UUID.test(sid) || sid === NIL_UUID) return no(401, "invalid_token");
  // 5. Recent sign-in, from amr (timestamps stay fixed across refreshes; see the threat model's verified facts).
  const signedInAt = lastSignInAt(i.claims.amr);
  if (signedInAt === null || i.now - signedInAt > REAUTH_WINDOW_S || signedInAt > i.now + SKEW_S) return no(401, "reauth_required");
  // 6. MFA, if the lead turned it on for super_admin.
  if (i.requireAal2 && i.claims.aal !== "aal2") return no(401, "mfa_required");
  // 7. Auth server: the user and the session still exist and the user isn't banned (signed out → session_not_found).
  const r = await i.getUser().catch(() => ({ networkError: true as const }));
  if ("networkError" in r || r.status === 429 || r.status >= 500) return no(503, "auth_unavailable");
  if (r.status !== 200) return no(401, "invalid_token");
  if ((r.body as { id?: unknown } | undefined)?.id !== i.claims.sub) return no(401, "invalid_token");
  // 8. D-004 credit budget. Unknown counts as too low (fail closed).
  if (i.creditsLeft === null || !(i.creditsLeft >= MIN_CREDITS)) return no(409, "credit_budget_low");
  // 9. Only a pending proposal, from a strong read. The ETag-conditional claim to "approving" comes AFTER #11, in the
  //    Function, conditioned on this read's ETag. A refusal at #9–#11 writes nothing: the proposal stays pending (D4).
  if (i.proposal.status !== "pending") return no(409, "not_pending");
  // 10. Diff-hash binding: the stored proposal must be byte-for-byte what the reviewer saw. Recomputed, never read back.
  const expected = diffHash(i.proposal);
  if (typeof i.submittedDiffHash !== "string" || !/^[0-9a-f]{64}$/.test(i.submittedDiffHash) ||
      !timingSafeEqual(Buffer.from(i.submittedDiffHash), Buffer.from(expected))) return no(409, "proposal_changed");
  // 11. Re-validate paths and content now. Never trust the proposal-time check.
  if (validateProposal(i.proposal.files).length > 0) return no(422, "proposal_invalid");
  // Audit record: who, which session, what. Never the token.
  return { ok: true, audit: { userId: i.claims.sub, sessionId: sid, proposalId: i.proposal.id, diffHash: expected, signedInAt } };
}
