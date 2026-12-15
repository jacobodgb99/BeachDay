// Supabase token and role check for every console Function (D-007). Owner: supabase-auth-engineer (Juno); reviewer: security-expert (Ward).
//
// What this file does (docs/architecture/auth.md §2, §4, §5; docs/security/console-rules.md §1, §2, §6.1):
//   - checkSupabaseEnv(env): the env guard. One implementation of the canonical forbidden-secret rule and the public-pair rule.
//     Every failure is `500 misconfigured`; the log names variables, never values.
//   - verifyAccessToken(token, level): the token checks (ES256 + kid from the header before any key lookup, signature against the
//     project JWKS, exp, iss, aud, role, is_anonymous, sub, session_id, aal), then public.profiles.role read with the CALLER's own
//     token under RLS, then at the `approve` level #4 real session_id, #5 recent sign-in, #6 aal2 (only if MFA is on), #7 the Auth
//     server (GET /auth/v1/user), in that order. It builds no Response: Otto's requireSuperAdmin (_lib/auth.ts) does.
//   - Re-auth constants (REAUTH_WINDOW_S, REAUTH_METHODS, SKEW_S) and lastSignInAt(amr), read by Approve and by AUTH-APR-03.
//
// Keys: only VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (public by design). No secret or service_role key exists, and
// the env guard refuses to run if one is present. The role is never read from a token claim, user_metadata or app_metadata.
//
// Test seams: createVerifier(options) takes an env object, a fetch, a key resolver and a clock. Functions never call it: they use
// verifyAccessToken, which is createVerifier({ env: process.env }) with no other option. No option skips a check.
import {
  createRemoteJWKSet,
  customFetch,
  decodeProtectedHeader,
  jwtVerify,
  type FetchImplementation,
  type JWTPayload,
  type JWTVerifyGetKey,
} from "jose";
import type { AuthFailureCode, AuthResult, GuardLevel, VerifiedCaller, VerifyAccessToken } from "../../../src/types/auth.ts";

// ---------------------------------------------------------------------------------------------------------------------------
// Constants (changing any of them is a security change: Ward reviews)
// ---------------------------------------------------------------------------------------------------------------------------

/** Approve needs a sign-in at most this many seconds old (console rules §1.1). */
export const REAUTH_WINDOW_S = 600;
/** A sign-in timestamp may be at most this many seconds in the future (clock skew, console rules §1.1). */
export const SKEW_S = 30;
/**
 * amr methods that count as a sign-in for the re-auth window (console rules §1.1). Never counted: token_refresh, recovery, otp,
 * magiclink, email/signup, invite, email_change, anonymous, mfa/recovery_code, and a legacy string-only amr.
 */
export const REAUTH_METHODS = ["password", "oauth", "totp", "mfa/phone", "mfa/webauthn", "passkey"] as const;
/**
 * MFA at Approve (check #6). Lead decision L2 (auth.md §15) is OPEN. auth.md §6 and console rules §1.2: "If the lead turns it on,
 * Approve requires aal2". Until the lead decides, it is off. The release gate (console rules §11 item 4) keeps commits off until L2
 * is recorded. Turning it on is a one-line change here, through git, reviewed by Ward.
 */
export const REQUIRE_AAL2_AT_APPROVE = false;
/** ES256 only (auth.md §5). Never none, never HS256; RS256 only after an explicit decision. */
export const ALLOWED_ALGS = ["ES256"] as const;
/**
 * jose's remote JWKS defaults, written out so a change is visible (auth.md §5: keep the defaults, never cache longer than
 * Supabase's 10-minute edge cache). An unknown kid refetches at most once per cooldown per warm instance.
 */
export const JWKS_CACHE_MAX_AGE_MS = 600_000;
export const JWKS_COOLDOWN_MS = 30_000;
export const JWKS_TIMEOUT_MS = 5_000;
/** Timeout for the Data API profile read and the Auth-server call. */
export const UPSTREAM_TIMEOUT_MS = 5_000;
/** Clock tolerance for exp/nbf, seconds (AUTH-API-04: "beyond the small clock tolerance"). */
export const CLOCK_TOLERANCE_S = 5;
/** Deny-only role cache per warm instance (console rules §2): "not super_admin" for at most 60 s. An allow is never cached. */
export const NEGATIVE_ROLE_CACHE_MS = 60_000;
const NEGATIVE_ROLE_CACHE_MAX = 5_000;
/** Longest token we look at. Real Supabase access tokens are a few kB at most. */
const MAX_TOKEN_LENGTH = 8_192;

const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
/** sub: a UUID (Supabase user ids are v4). */
const SUB_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** session_id: any well-formed UUID except the nil UUID (console rules §1 #4: the Auth server skips its session check without one). */
const SESSION_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NIL_UUID = "00000000-0000-0000-0000-000000000000";

// ---------------------------------------------------------------------------------------------------------------------------
// Env guard (console rules §6.1, the canonical rule; same regex and JWT test as scripts/lib/env-rules.mjs)
// ---------------------------------------------------------------------------------------------------------------------------

export type Env = Readonly<Record<string, string | undefined>>;

/** A variable NAME matching this is forbidden even when its value is empty: being set is the misconfiguration. */
export const FORBIDDEN_ENV_NAME = /(^|_)SERVICE_(ROLE|KEY)|^(VITE_|NEXT_PUBLIC_)?SUPABASE_.*(SECRET|JWT|SERVICE)/i;
/** The public key slot must hold a publishable key (never a secret key or a legacy JWT). */
export const PUBLISHABLE_KEY_PATTERN = /^sb_publishable_[A-Za-z0-9_-]{10,}$/;
/**
 * True if the text CONTAINS a JWT-shaped token whose payload mentions service_role (the legacy key that bypasses RLS).
 * Same approach as allowlist.ts (Ward, F-05): split the text into dot-separated tokens and decode every middle part, so a
 * header or payload that doesn't start with `eyJ` (for example JSON written as `{ "role"…`) can't slip through. Substring
 * test on the decoded text, so spacing or key order in the JSON doesn't matter. Linear in the input.
 */
export function hasServiceRoleJwt(text: string): boolean {
  for (const token of text.split(/[^A-Za-z0-9_\-+/=.]+/)) {
    const parts = token.split(".");
    if (parts.length < 3) continue;
    for (let i = 1; i < parts.length - 1; i++) {
      const part = parts[i] ?? "";
      if (part.length < 10) continue;
      if (Buffer.from(part, "base64").toString("utf8").includes("service_role")) return true;
    }
  }
  return false;
}

/**
 * Names of variables caught by the canonical rule: a forbidden NAME (even empty), a value that CONTAINS `sb_secret_`, or a value
 * that contains a service_role JWT. Sorted. Values are never returned.
 */
export function forbiddenSupabaseEnv(env: Env): string[] {
  const bad: string[] = [];
  for (const [name, value] of Object.entries(env)) {
    if (FORBIDDEN_ENV_NAME.test(name)) bad.push(name);
    else if (typeof value === "string" && (value.includes("sb_secret_") || hasServiceRoleJwt(value))) bad.push(name);
  }
  return bad.sort();
}

/**
 * `https://<project-ref>.supabase.co` exactly: https, a single-label ref, no port, credentials, path (not even a trailing slash),
 * query or fragment. Returns the origin, or null.
 */
export function supabaseProjectOrigin(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.endsWith("/")) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const ok =
    u.protocol === "https:" && /^[a-z0-9]+\.supabase\.co$/.test(u.hostname) && u.port === "" && u.username === "" &&
    u.password === "" && u.pathname === "/" && u.search === "" && u.hash === "" && raw === u.origin;
  return ok ? u.origin : null;
}

/**
 * Why the public pair is not acceptable (a fixed reason for the log, never a value), or null when it is. Same rules as
 * checkSupabaseEnv, which also runs the forbidden-secret rule; prefer that one.
 */
export function publicPairProblem(url: unknown, key: unknown): string | null {
  if (typeof url !== "string" || url === "") return "VITE_SUPABASE_URL is not set";
  if (supabaseProjectOrigin(url) === null) return "VITE_SUPABASE_URL is not https://<project-ref>.supabase.co";
  if (typeof key !== "string" || key === "") return "VITE_SUPABASE_PUBLISHABLE_KEY is not set";
  if (!PUBLISHABLE_KEY_PATTERN.test(key)) return "VITE_SUPABASE_PUBLISHABLE_KEY is not an sb_publishable_ key";
  return null;
}

export type EnvCheck =
  | { readonly ok: true; readonly supabaseUrl: string; readonly publishableKey: string }
  | { readonly ok: false; readonly status: 500; readonly code: "misconfigured"; readonly logDetail: string };

/**
 * The env guard. Every Function runs it first (through requireSuperAdmin), and verifyAccessToken runs it again on every call.
 * Failure is always `500 misconfigured`; `logDetail` is for the log only and holds variable NAMES and a reason, never a value.
 */
export function checkSupabaseEnv(env: Env): EnvCheck {
  const forbidden = forbiddenSupabaseEnv(env);
  if (forbidden.length > 0) return misconfigured(`forbidden variable(s): ${forbidden.join(", ")}`);
  const url = env.VITE_SUPABASE_URL;
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const problem = publicPairProblem(url, key);
  if (problem !== null || typeof url !== "string" || typeof key !== "string") return misconfigured(problem ?? "public pair");
  return { ok: true, supabaseUrl: url, publishableKey: key };
}

function misconfigured(logDetail: string): EnvCheck {
  return { ok: false, status: 500, code: "misconfigured", logDetail };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Re-auth helper (console rules §1.1)
// ---------------------------------------------------------------------------------------------------------------------------

/** Latest amr timestamp (epoch seconds) among REAUTH_METHODS, or null. Legacy string entries have no timestamp and never count. */
export function lastSignInAt(amr: unknown): number | null {
  if (!Array.isArray(amr)) return null;
  let best: number | null = null;
  for (const entry of amr) {
    if (!isRecord(entry)) continue;
    const { method, timestamp } = entry;
    if (typeof method !== "string" || !(REAUTH_METHODS as readonly string[]).includes(method)) continue;
    if (typeof timestamp !== "number" || !Number.isInteger(timestamp)) continue;
    if (best === null || timestamp > best) best = timestamp;
  }
  return best;
}

/** True if a sign-in at `signedInAt` is recent enough for Approve at `now` (both epoch seconds). Boundary: exactly 600 s passes. */
export function isRecentSignIn(signedInAt: number | null, now: number): boolean {
  return signedInAt !== null && now - signedInAt <= REAUTH_WINDOW_S && signedInAt <= now + SKEW_S;
}

// ---------------------------------------------------------------------------------------------------------------------------
// The verifier
// ---------------------------------------------------------------------------------------------------------------------------

/** One log line per refusal. `reason` is a fixed phrase or variable names; never a token, a header or an upstream body. */
export interface AuthLogEntry {
  readonly msg: "auth_refused";
  readonly code: AuthFailureCode;
  readonly status: 401 | 403 | 500 | 503;
  readonly level: GuardLevel;
  readonly reason: string;
}

export interface VerifierOptions {
  /** Environment read on every call (process.env in production). The env guard runs on it every time. */
  readonly env: Env;
  /** Data API, Auth server and JWKS requests. Default: global fetch. */
  readonly fetch?: typeof fetch;
  /** Key resolver override (tests: jose createLocalJWKSet). Default: the project's remote JWKS via `fetch`. */
  readonly jwks?: JWTVerifyGetKey;
  /** Clock, epoch seconds. Default: Date.now() / 1000. */
  readonly now?: () => number;
  /** Check #6. Default: REQUIRE_AAL2_AT_APPROVE. */
  readonly requireAal2AtApprove?: boolean;
  /** Deny-only role cache lifetime. Default NEGATIVE_ROLE_CACHE_MS; 0 turns it off. Never above 60 s. */
  readonly negativeRoleCacheMs?: number;
  /** Where refusals are logged. Default: one JSON line on console.warn. */
  readonly log?: (entry: AuthLogEntry) => void;
}

type Failure = Extract<AuthResult, { ok: false }>;
const fail = (status: Failure["status"], code: AuthFailureCode): Failure => ({ ok: false, status, code });

const defaultLog = (entry: AuthLogEntry): void => {
  console.warn(JSON.stringify(entry));
};

/** jose key-lookup errors that mean "this token names no usable key" (401). Anything else from the lookup is an outage (503). */
const KEY_LOOKUP_TOKEN_ERRORS = new Set(["ERR_JWKS_NO_MATCHING_KEY", "ERR_JWKS_MULTIPLE_MATCHING_KEYS", "ERR_JOSE_NOT_SUPPORTED"]);

/**
 * Builds a verifier. Functions do NOT call this: they import `verifyAccessToken`. Tests pass a fake env, fetch, key set and clock.
 * Every option only replaces where data comes from; no option turns a check off (MFA and the cache lifetime only follow their
 * documented constants unless a test sets them).
 */
export function createVerifier(options: VerifierOptions): VerifyAccessToken {
  const doFetch: typeof fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const now = options.now ?? (() => Date.now() / 1000);
  const requireAal2 = options.requireAal2AtApprove ?? REQUIRE_AAL2_AT_APPROVE;
  const cacheMs = Math.min(Math.max(options.negativeRoleCacheMs ?? NEGATIVE_ROLE_CACHE_MS, 0), NEGATIVE_ROLE_CACHE_MS);
  const log = options.log ?? defaultLog;
  const remoteSets = new Map<string, JWTVerifyGetKey>();
  /** sub -> epoch ms until which "not super_admin" is assumed. */
  const notSuperAdmin = new Map<string, number>();

  const jwksFor = (origin: string): JWTVerifyGetKey => {
    if (options.jwks) return options.jwks;
    let set = remoteSets.get(origin);
    if (!set) {
      const jwksFetch: FetchImplementation = (url, init) => doFetch(url, init);
      set = createRemoteJWKSet(new URL(`${origin}/auth/v1/.well-known/jwks.json`), {
        cacheMaxAge: JWKS_CACHE_MAX_AGE_MS,
        cooldownDuration: JWKS_COOLDOWN_MS,
        timeoutDuration: JWKS_TIMEOUT_MS,
        [customFetch]: jwksFetch,
      });
      remoteSets.set(origin, set);
    }
    return set;
  };

  const cachedDeny = (sub: string, nowMs: number): boolean => {
    const until = notSuperAdmin.get(sub);
    if (until === undefined) return false;
    if (until > nowMs) return true;
    notSuperAdmin.delete(sub);
    return false;
  };
  const rememberDeny = (sub: string, nowMs: number): void => {
    if (cacheMs <= 0) return;
    notSuperAdmin.delete(sub);
    notSuperAdmin.set(sub, nowMs + cacheMs);
    while (notSuperAdmin.size > NEGATIVE_ROLE_CACHE_MAX) {
      const oldest = notSuperAdmin.keys().next().value;
      if (oldest === undefined) break;
      notSuperAdmin.delete(oldest);
    }
  };

  return async (token: string, level: GuardLevel): Promise<AuthResult> => {
    const refuse = (status: Failure["status"], code: AuthFailureCode, reason: string): Failure => {
      try {
        log({ msg: "auth_refused", code, status, level, reason });
      } catch {
        /* logging never changes the answer */
      }
      return fail(status, code);
    };

    // 0. Env guard, on every call (Otto's requireSuperAdmin runs it first too).
    const env = checkSupabaseEnv(options.env);
    if (!env.ok) return refuse(500, "misconfigured", env.logDetail);
    const { supabaseUrl, publishableKey } = env;

    // 1. Shape. No network and no crypto for anything that is not one compact JWS.
    if (typeof token !== "string" || token.length === 0) return refuse(401, "no_token", "empty token");
    if (token.length > MAX_TOKEN_LENGTH || !JWT_SHAPE.test(token)) return refuse(401, "invalid_token", "not a compact JWT");

    // 2. Header first: alg ES256 and a kid, before any key lookup (alg none / HS256 never reach the JWKS or the Auth server).
    let header: ReturnType<typeof decodeProtectedHeader>;
    try {
      header = decodeProtectedHeader(token);
    } catch {
      return refuse(401, "invalid_token", "unreadable header");
    }
    const { alg, kid } = header;
    if (typeof alg !== "string" || !(ALLOWED_ALGS as readonly string[]).includes(alg)) return refuse(401, "invalid_token", "alg not allowed");
    if (typeof kid !== "string" || kid.length === 0) return refuse(401, "invalid_token", "kid missing");

    // 3. Key lookup (JWKS). A kid the set doesn't hold is the token's fault; an unreachable or broken JWKS is an outage.
    const [protectedPart = "", payloadPart = "", signaturePart = ""] = token.split(".");
    let key: Awaited<ReturnType<JWTVerifyGetKey>>;
    try {
      key = await jwksFor(supabaseUrl)({ ...header, alg, kid }, { protected: protectedPart, payload: payloadPart, signature: signaturePart });
    } catch (err) {
      const code = isRecord(err) && typeof err.code === "string" ? err.code : "";
      if (KEY_LOOKUP_TOKEN_ERRORS.has(code)) return refuse(401, "invalid_token", "no usable key for kid");
      return refuse(503, "auth_unavailable", "jwks unavailable");
    }

    // 4. Signature, exp, nbf, iss, aud (string or array containing "authenticated"), with jose; then our own claim checks.
    const nowS = now();
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, key, {
        algorithms: [...ALLOWED_ALGS],
        issuer: `${supabaseUrl}/auth/v1`,
        audience: "authenticated",
        requiredClaims: ["sub", "exp", "session_id", "role"],
        clockTolerance: CLOCK_TOLERANCE_S,
        currentDate: new Date(nowS * 1000),
      }));
    } catch {
      return refuse(401, "invalid_token", "signature, exp, nbf, iss, aud or required claim");
    }
    if (payload.role !== "authenticated") return refuse(401, "invalid_token", "role claim is not authenticated");
    if (payload.is_anonymous === true) return refuse(401, "invalid_token", "anonymous user");
    const sub = payload.sub;
    if (typeof sub !== "string" || !SUB_UUID.test(sub)) return refuse(401, "invalid_token", "sub is not a uuid");
    const sessionId = payload.session_id;
    if (typeof sessionId !== "string" || !SESSION_UUID.test(sessionId) || sessionId === NIL_UUID) {
      return refuse(401, "invalid_token", "session_id missing, malformed or nil");
    }
    const aal = payload.aal;
    if (aal !== "aal1" && aal !== "aal2") return refuse(401, "invalid_token", "aal claim missing or unknown");
    const exp = payload.exp;
    if (typeof exp !== "number") return refuse(401, "invalid_token", "exp missing");

    // 5. The role: public.profiles.role, read with the CALLER's token and the publishable key (RLS: own row only).
    //    Exactly one row with role super_admin, else 403 not_super_admin. A deny may be cached for <= 60 s; an allow never is.
    const nowMs = nowS * 1000;
    if (cachedDeny(sub, nowMs)) return refuse(403, "not_super_admin", "role: cached deny");
    let res: Response;
    try {
      res = await doFetch(`${supabaseUrl}/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(sub)}`, {
        method: "GET",
        headers: { apikey: publishableKey, authorization: `Bearer ${token}`, accept: "application/json" },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: "error",
      });
    } catch {
      return refuse(503, "auth_unavailable", "data api unreachable");
    }
    if (res.status === 401) return refuse(401, "invalid_token", "data api rejected the token");
    if (!res.ok) return refuse(503, "auth_unavailable", `data api status ${res.status}`);
    let rows: unknown;
    try {
      rows = await res.json();
    } catch {
      return refuse(503, "auth_unavailable", "data api body is not json");
    }
    if (!Array.isArray(rows) || rows.length !== 1 || !isRecord(rows[0]) || rows[0].role !== "super_admin") {
      rememberDeny(sub, nowMs);
      return refuse(403, "not_super_admin", Array.isArray(rows) && rows.length === 1 ? "role is not super_admin" : "profile rows: not exactly one");
    }

    const signedInAt = lastSignInAt(payload.amr);
    const caller: VerifiedCaller = {
      userId: sub,
      sessionId,
      role: "super_admin",
      aal,
      lastSignInAt: signedInAt ?? 0,
      expiresAt: exp,
    };
    if (level === "standard") return { ok: true, caller };

    // Approve level, console rules §1 #4-#7, in this order. (#1-#3 ran in requireSuperAdmin before this call.)
    // #4 real session_id: already enforced above for every level, before any network call (AUTH-APR-14).
    // #5 recent sign-in from amr (never iat: a refresh changes iat, not amr).
    if (!isRecentSignIn(signedInAt, nowS)) return refuse(401, "reauth_required", "no sign-in within the re-auth window");
    // #6 aal2, only if MFA is required.
    if (requireAal2 && aal !== "aal2") return refuse(401, "mfa_required", "aal2 required");
    // #7 the Auth server: the user and this session still exist (a signed-out session answers session_not_found).
    const user = await fetchAuthUser(doFetch, supabaseUrl, publishableKey, token);
    if (user.kind === "unavailable") return refuse(503, "auth_unavailable", user.reason);
    if (user.kind === "rejected") return refuse(401, "invalid_token", user.reason);
    if (user.id !== sub) return refuse(401, "invalid_token", "auth server user id differs from sub");
    return { ok: true, caller };
  };
}

export type AuthUserResult =
  | { readonly kind: "ok"; readonly id: unknown }
  | { readonly kind: "rejected"; readonly reason: string }
  | { readonly kind: "unavailable"; readonly reason: string };

/**
 * GET /auth/v1/user with the caller's token: supabase.auth.getUser(jwt) as one plain request (approve level only, check #7).
 * 200 -> the user id; 429, 5xx, network error or a non-JSON body -> unavailable (503); any other status -> rejected (401).
 */
export async function fetchAuthUser(
  doFetch: typeof fetch,
  supabaseUrl: string,
  publishableKey: string,
  token: string,
): Promise<AuthUserResult> {
  let res: Response;
  try {
    res = await doFetch(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: { apikey: publishableKey, authorization: `Bearer ${token}`, accept: "application/json" },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      redirect: "error",
    });
  } catch {
    return { kind: "unavailable", reason: "auth server unreachable" };
  }
  if (res.status === 429 || res.status >= 500) return { kind: "unavailable", reason: `auth server status ${res.status}` };
  if (res.status !== 200) return { kind: "rejected", reason: `auth server status ${res.status}` };
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { kind: "unavailable", reason: "auth server body is not json" };
  }
  return { kind: "ok", id: isRecord(body) ? body.id : undefined };
}

// ---------------------------------------------------------------------------------------------------------------------------
// The production verifier
// ---------------------------------------------------------------------------------------------------------------------------

let productionVerifier: VerifyAccessToken | undefined;

/**
 * The one Functions use (through Otto's requireSuperAdmin). Reads process.env on every call; the JWKS cache and the deny-only
 * role cache live for the warm instance. Takes no options, so no request or caller can swap the key set, fetch or clock.
 */
export const verifyAccessToken: VerifyAccessToken = (token, level) => {
  productionVerifier ??= createVerifier({ env: process.env });
  return productionVerifier(token, level);
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
