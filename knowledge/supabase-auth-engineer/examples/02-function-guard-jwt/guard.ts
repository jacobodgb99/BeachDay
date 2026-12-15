// Guard for a Netlify Function: "a verified Supabase access token AND role super_admin, on every request".
// Uses only the project URL and the publishable key. The secret / service_role key must not exist anywhere.
//
// Mapping to the contract in docs/architecture/auth.md section 2 (this example is one file; the build splits it):
//   - the token checks, the profile read and the `standard` level are Juno's verifyAccessToken(token, "standard") in _lib/supabase-auth.ts;
//   - the env guard, the bearer header and the JSON Response are Otto's requireSuperAdmin(req, level, opts) in _lib/auth.ts, which at
//     the "approve" level first runs checks #1-#3 (GateFailureCode: job_mac_not_accepted, not_production, commits_disabled) from the
//     request, env and { deployContext } alone, before it verifies the token (review decision D6). Those are not in this example;
//     neither are reauth_required, mfa_required and the Auth-server getUser() of the approve level (checks #5-#7).
import { decodeProtectedHeader, jwtVerify, createRemoteJWKSet, type JWTVerifyGetKey } from 'jose';

export interface GuardConfig {
  /** https://<project-ref>.supabase.co (the public VITE_SUPABASE_URL value) */
  supabaseUrl: string;
  /** sb_publishable_... (the public VITE_SUPABASE_PUBLISHABLE_KEY value) */
  publishableKey: string;
  /** Resolves signing keys. Production: remoteJwks(url). Tests: createLocalJWKSet. */
  jwks: JWTVerifyGetKey;
  /** Injected so tests need no network. Defaults to global fetch. */
  fetch?: typeof fetch;
  /** process.env (or a copy). Checked for forbidden Supabase keys on every call. */
  env?: Record<string, string | undefined>;
}

/**
 * The only codes a response body may carry (docs/architecture/auth.md section 2, AuthFailureCode; doc 04 section 5.2).
 * Prose and internal sub-codes never go to the client (security review 2026-12-11, D1 and D2).
 */
export type GuardCode = 'no_token' | 'invalid_token' | 'not_super_admin' | 'auth_unavailable' | 'misconfigured';

export type GuardResult =
  | { ok: true; userId: string; role: 'super_admin'; sessionId: string }
  | {
      ok: false;
      status: 401 | 403 | 500 | 503;
      code: GuardCode;
      /** For the Function log only: a reason or variable NAMES, never a value, never sent to the client. */
      detail?: string;
    };

/**
 * ES256 only: the algorithm Supabase's asymmetric signing keys use and auth.md section 5 pins. HS256 and "none" are never
 * accepted (RFC 8725 sections 3.1 and 3.2). RS256 would need an explicit decision and a config value, not a default.
 */
export const ALLOWED_ALGS = ['ES256'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** session_id: any well-formed UUID, but not the nil UUID (console rules section 1 #4; the Auth server skips its session check when none is present). */
const SESSION_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NIL_UUID = '00000000-0000-0000-0000-000000000000';
const BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;

/** jose caches the key set (10 minutes by default), as Supabase's own docs advise: do not cache longer. */
export function remoteJwks(supabaseUrl: string): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`));
}

/**
 * Canonical env rule (security review F-03, console rules section 6). Same regex as Penny's example 02.
 * A NAME matching this fails even when the value is empty: SUPABASE_SECRET_KEY, SUPABASE_SERVICE_ROLE_KEY,
 * SUPABASE_SERVICE_KEY, SUPABASE_JWT_SECRET (the legacy shared HS256 secret: whoever holds it can mint any token),
 * any *_SERVICE_ROLE or *_SERVICE_KEY name, with or without a VITE_ / NEXT_PUBLIC_ prefix.
 */
const FORBIDDEN_NAME = /(^|_)SERVICE_(ROLE|KEY)|^(VITE_|NEXT_PUBLIC_)?SUPABASE_.*(SECRET|JWT|SERVICE)/i;

/** Public pair, same shape rules as Penny's example 02: https://<ref>.supabase.co exactly, and an sb_publishable_ key. */
const PUBLISHABLE_KEY = /^sb_publishable_[A-Za-z0-9_-]{10,}$/;

export function supabaseProjectOrigin(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  const ok = u.protocol === 'https:' && /^[a-z0-9]+\.supabase\.co$/.test(u.hostname) && u.port === '' && u.username === '' &&
    u.password === '' && u.pathname === '/' && u.search === '' && u.hash === '' && !raw.endsWith('/');
  return ok ? u.origin : null;
}

/** Why the public pair is not acceptable (a reason for the log, never a value), or null when it is. */
export function publicPairProblem(url: unknown, key: unknown): string | null {
  if (supabaseProjectOrigin(url) === null) return 'supabase url is not https://<project-ref>.supabase.co';
  if (typeof key !== 'string' || key.length === 0) return 'publishable key missing';
  if (!PUBLISHABLE_KEY.test(key)) return 'key is not an sb_publishable_ key';
  return null;
}

function payloadRole(value: string): string | undefined {
  const parts = value.split('.');
  if (parts.length !== 3) return undefined;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))?.role;
  } catch {
    return undefined;
  }
}

/**
 * Names of environment variables that must not exist: a forbidden NAME (even when empty), a value that CONTAINS
 * `sb_secret_`, or a value that is a service_role JWT under any name. Values are never returned or logged.
 */
export function forbiddenSupabaseEnv(env: Record<string, string | undefined>): string[] {
  const bad = new Set<string>();
  for (const [name, value] of Object.entries(env)) {
    if (FORBIDDEN_NAME.test(name)) bad.add(name);
    else if (typeof value === 'string' && (value.includes('sb_secret_') || payloadRole(value) === 'service_role')) bad.add(name);
  }
  return [...bad].sort();
}

const deny = (status: 401 | 403 | 500 | 503, code: GuardCode, detail?: string): GuardResult => ({ ok: false, status, code, detail });

export async function requireSuperAdmin(req: Request, cfg: GuardConfig): Promise<GuardResult> {
  // 0. Fail closed if a key that bypasses RLS is configured. Checked before anything else, even for valid tokens.
  //    The response says only `misconfigured`; the variable NAMES go to the log field.
  const forbidden = forbiddenSupabaseEnv(cfg.env ?? {});
  if (forbidden.length > 0) return deny(500, 'misconfigured', `forbidden variable(s): ${forbidden.join(', ')}`);
  // 0b. The public pair (the values in use, and the public env vars when present) must be a project URL and an sb_publishable_ key.
  const envKey = cfg.env?.VITE_SUPABASE_PUBLISHABLE_KEY;
  const envUrl = cfg.env?.VITE_SUPABASE_URL;
  const pairProblem =
    publicPairProblem(cfg.supabaseUrl, cfg.publishableKey) ??
    (envKey !== undefined ? publicPairProblem(cfg.supabaseUrl, envKey) : null) ??
    (envUrl !== undefined && supabaseProjectOrigin(envUrl) === null ? 'VITE_SUPABASE_URL is not a project URL' : null);
  if (pairProblem) return deny(500, 'misconfigured', pairProblem);

  // 1. Authorization: Bearer <jwt>. The browser never sends this header by itself, so cross-site requests lack it.
  const authz = req.headers.get('authorization');
  if (!authz) return deny(401, 'no_token');
  const m = BEARER.exec(authz);
  if (!m) return deny(401, 'invalid_token', 'authorization header is not a Bearer JWT');
  const token = m[1];

  // 2. Look at the header first. alg none / HS256 / unknown kid are rejected before any key lookup or network call.
  let header;
  try { header = decodeProtectedHeader(token); } catch { return deny(401, 'invalid_token', 'unreadable header'); }
  if (!header.alg || !ALLOWED_ALGS.includes(header.alg) || typeof header.kid !== 'string') return deny(401, 'invalid_token', 'alg not ES256 or kid missing');

  // 3. Signature, expiry, issuer and audience. getClaims() in supabase-js checks the signature and exp only.
  let payload;
  try {
    ({ payload } = await jwtVerify(token, cfg.jwks, {
      algorithms: ALLOWED_ALGS,
      issuer: `${cfg.supabaseUrl}/auth/v1`,
      audience: 'authenticated',
      requiredClaims: ['sub', 'exp'],
      clockTolerance: 5,
    }));
  } catch {
    return deny(401, 'invalid_token', 'signature, exp, iss or aud');
  }
  if (payload.role !== 'authenticated' || payload.is_anonymous === true) return deny(401, 'invalid_token', 'role is not authenticated, or anonymous user');
  const sub = payload.sub;
  if (typeof sub !== 'string' || !UUID.test(sub)) return deny(401, 'invalid_token', 'sub is not a UUID');
  // 3b. A real session: session_id must be a UUID and not the nil UUID (doc 04 section 5.2 step 3, console rules section 1 #4).
  const sid = payload.session_id;
  if (typeof sid !== 'string' || !SESSION_UUID.test(sid) || sid === NIL_UUID) return deny(401, 'invalid_token', 'session_id missing, malformed or nil');

  // 4. The role comes from public.profiles, read with the CALLER's token and the publishable key (RLS applies),
  //    never from a claim the browser or the user can influence.
  const doFetch = cfg.fetch ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${cfg.supabaseUrl}/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(sub)}`, {
      headers: { apikey: cfg.publishableKey, authorization: `Bearer ${token}`, accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return deny(503, 'auth_unavailable', 'data api unreachable'); // paused project, network error, timeout: fail closed
  }
  if (res.status === 401) return deny(401, 'invalid_token', 'data api rejected the token'); // e.g. key revoked since the local check
  if (!res.ok) return deny(503, 'auth_unavailable', `data api status ${res.status}`);
  let rows: unknown;
  try { rows = await res.json(); } catch { return deny(503, 'auth_unavailable', 'data api bad response'); }
  // Zero rows, two rows or any odd shape is the same 403 as a plain user: no separate "no profile" code (review D1).
  if (!Array.isArray(rows) || rows.length !== 1) return deny(403, 'not_super_admin', 'profile rows: not exactly one');
  const role = (rows[0] as { role?: unknown }).role;
  if (role !== 'super_admin') return deny(403, 'not_super_admin');

  return { ok: true, userId: sub, role: 'super_admin', sessionId: sid };
}

/** JSON error body: only the contract code. `detail` stays in the log (the caller logs it; never the token or a value). */
export function toResponse(r: GuardResult): Response | null {
  if (r.ok) return null;
  const headers: Record<string, string> = { 'content-type': 'application/json', 'cache-control': 'no-store' };
  if (r.status === 401) headers['www-authenticate'] = 'Bearer';
  return new Response(JSON.stringify({ error: r.code }), { status: r.status, headers });
}
