// Guard for a Netlify Function: "a verified Supabase access token AND role super_admin, on every request".
// Uses only the project URL and the publishable key. The secret / service_role key must not exist anywhere.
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

export type GuardResult =
  | { ok: true; userId: string; role: 'super_admin' }
  | { ok: false; status: 401 | 403 | 500 | 503; code: string };

/** Asymmetric algorithms only. HS256 and "none" are never accepted (RFC 8725 sections 3.1 and 3.2). */
export const ALLOWED_ALGS = ['ES256', 'RS256'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;

/** jose caches the key set (10 minutes by default), as Supabase's own docs advise: do not cache longer. */
export function remoteJwks(supabaseUrl: string): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`));
}

// SUPABASE_JWT_SECRET is the legacy shared HS256 secret: whoever holds it can mint any token, so it must not exist (AUTH-ENV-01).
const FORBIDDEN_ENV_NAMES = ['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_KEY', 'SUPABASE_JWT_SECRET'];

const PUBLISHABLE_PREFIX = 'sb_publishable_';

/**
 * The only Supabase key the Functions may hold is the publishable key (AUTH-ENV-04). Requiring the prefix catches a
 * pasted secret key, a legacy service_role JWT or a legacy anon JWT in the public slot. Returns a reason, never the value.
 */
export function publishableKeyProblem(key: unknown): string | null {
  if (typeof key !== 'string' || key.length === 0) return 'missing';
  if (!key.startsWith(PUBLISHABLE_PREFIX) || key.length <= PUBLISHABLE_PREFIX.length) return 'not an sb_publishable_ key';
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

/** Names of environment variables that must not exist. Values are never returned or logged. */
export function forbiddenSupabaseEnv(env: Record<string, string | undefined>): string[] {
  const bad: string[] = [];
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined || value === '') continue;
    if (FORBIDDEN_ENV_NAMES.includes(name)) bad.push(name);
    else if (value.startsWith('sb_secret_')) bad.push(name);
    else if (payloadRole(value) === 'service_role') bad.push(name); // a legacy service_role JWT under any name
  }
  return bad;
}

const deny = (status: 401 | 403 | 500 | 503, code: string): GuardResult => ({ ok: false, status, code });

export async function requireSuperAdmin(req: Request, cfg: GuardConfig): Promise<GuardResult> {
  // 0. Fail closed if a key that bypasses RLS is configured. Checked before anything else, even for valid tokens.
  if (forbiddenSupabaseEnv(cfg.env ?? {}).length > 0) return deny(500, 'forbidden_supabase_key_configured');
  // 0b. The key in use (and the public env var, when present) must be an sb_publishable_ key. Misconfiguration fails closed too.
  const envKey = cfg.env?.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (publishableKeyProblem(cfg.publishableKey) !== null || (envKey !== undefined && publishableKeyProblem(envKey) !== null))
    return deny(500, 'publishable_key_invalid');

  // 1. Authorization: Bearer <jwt>. The browser never sends this header by itself, so cross-site requests lack it.
  const m = BEARER.exec(req.headers.get('authorization') ?? '');
  if (!m) return deny(401, 'missing_or_malformed_token');
  const token = m[1];

  // 2. Look at the header first. alg none / HS256 / unknown kid are rejected before any key lookup or network call.
  let header;
  try { header = decodeProtectedHeader(token); } catch { return deny(401, 'malformed_token'); }
  if (!header.alg || !ALLOWED_ALGS.includes(header.alg) || typeof header.kid !== 'string') return deny(401, 'bad_header');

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
    return deny(401, 'invalid_token');
  }
  if (payload.role !== 'authenticated' || payload.is_anonymous === true) return deny(401, 'wrong_token_kind');
  const sub = payload.sub;
  if (typeof sub !== 'string' || !UUID.test(sub)) return deny(401, 'bad_subject');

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
    return deny(503, 'auth_backend_unreachable'); // paused project, network error, timeout: fail closed
  }
  if (res.status === 401) return deny(401, 'rejected_by_data_api'); // e.g. key revoked since the local check
  if (!res.ok) return deny(503, 'auth_backend_error');
  let rows: unknown;
  try { rows = await res.json(); } catch { return deny(503, 'auth_backend_bad_response'); }
  if (!Array.isArray(rows) || rows.length !== 1) return deny(403, 'no_profile');
  const role = (rows[0] as { role?: unknown }).role;
  if (role !== 'super_admin') return deny(403, 'not_super_admin');

  return { ok: true, userId: sub, role: 'super_admin' };
}

/** JSON error body without details that help an attacker; the code is for logs and tests. */
export function toResponse(r: GuardResult): Response | null {
  if (r.ok) return null;
  return new Response(JSON.stringify({ error: r.status === 403 ? 'forbidden' : r.status === 401 ? 'unauthorized' : 'unavailable' }), {
    status: r.status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'www-authenticate': r.status === 401 ? 'Bearer' : '' },
  });
}
