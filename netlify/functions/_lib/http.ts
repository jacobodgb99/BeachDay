// HTTP helpers for every /api/* Function: JSON with no-store, refusals that carry a contract code only,
// and structured log lines that never contain a token, a key or an upstream body.
// Rules: docs/security/console-rules.md §2 (bodies are {"error": code}) and §7 (logging); doc 04 §5.2.
import type { API_ERROR_STATUS, ApiErrorCode } from "../../../src/types/console.ts";

/**
 * The one HTTP status of each code. A type-only copy of API_ERROR_STATUS (src/types/console.ts): Functions import
 * only types from src/** (console rules §5), and `typeof` makes a missing, extra or different status a compile error.
 */
export const ERROR_STATUS: typeof API_ERROR_STATUS = {
  credentials_in_url: 400,
  invalid_request: 400,
  no_token: 401,
  invalid_token: 401,
  reauth_required: 401,
  mfa_required: 401,
  cross_site: 403,
  job_mac_not_accepted: 403,
  not_super_admin: 403,
  not_production: 403,
  commits_disabled: 403,
  not_found: 404,
  method_not_allowed: 405,
  credit_budget_low: 409,
  not_pending: 409,
  proposal_changed: 409,
  proposal_stale: 409,
  proposal_invalid: 422,
  rate_limited: 429,
  budget_exhausted: 429,
  misconfigured: 500,
  commit_failed: 502,
  auth_unavailable: 503,
};

const BASE_HEADERS = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
} as const;

/** A JSON response with `Cache-Control: no-store`. No CORS headers, no cookies, ever. */
export function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...BASE_HEADERS, "content-type": "application/json; charset=utf-8", ...extra },
  });
}

/** A refusal: exactly `{"error": code}` with the code's one status. */
export function apiError(code: ApiErrorCode, extra: Record<string, string> = {}): Response {
  return json(ERROR_STATUS[code], { error: code }, extra);
}

/** 405 for a method the route doesn't serve. No `Access-Control-Allow-*` header (no CORS on /api/*). */
export function methodNotAllowed(allow: readonly string[]): Response {
  return apiError("method_not_allowed", { allow: allow.join(", ") });
}

/** Reads a JSON object body of at most `maxBytes`. Returns null for anything else (the route answers invalid_request). */
export async function readJsonObject(req: Request, maxBytes = 64 * 1024): Promise<Record<string, unknown> | null> {
  let text: string;
  try {
    text = await req.text();
  } catch {
    return null;
  }
  if (Buffer.byteLength(text, "utf8") > maxBytes) return null;
  try {
    const v: unknown = JSON.parse(text);
    return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// ─── Logging ────────────────────────────────────────────────────────────────

const JWT_LIKE = /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const SECRET_LIKE = /(sk-ant-|github_pat_|gh[pousr]_|sb_secret_)[A-Za-z0-9_-]*/g;
const REDACT_KEYS = /^(authorization|apikey|api_key|cookie|set-cookie|token|access_token|refresh_token|x-job-mac|mac|password)$/i;

/** Removes token-shaped strings and credential fields from anything about to be logged. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[deep]";
  if (typeof value === "string") return value.replace(JWT_LIKE, "[jwt]").replace(SECRET_LIKE, "[secret]");
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = REDACT_KEYS.test(k) ? "[redacted]" : redact(v, depth + 1);
    return out;
  }
  return value;
}

/** One structured JSON line per event: route, status, ids, reason codes. Never a token, prompt or upstream body. */
export function log(entry: Record<string, unknown>): void {
  console.log(JSON.stringify(redact({ t: new Date().toISOString(), ...entry })));
}
