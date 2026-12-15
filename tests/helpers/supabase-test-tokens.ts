// Offline Supabase for unit and Function tests: a locally generated ES256 key, its JWKS, signed access tokens, forged tokens,
// and a recording fake of the three Supabase endpoints a Function calls (JWKS, Data API profiles read, GET /auth/v1/user).
// Everything is fake and generated per process. No real project, key or token; no network.
// Owner for this build: supabase-auth-engineer (Juno). Reused by Otto's Function tests and Tess's AUTH-API matrix.
//
// Typical use:
//   const signer = await createTestSigner();
//   const sb = fakeSupabase({ signer, profiles: { [LEAD_ID]: "super_admin", [USER_ID]: "user" } });
//   const verify = createVerifier({ env: TEST_ENV, fetch: sb.fetch, now: () => NOW });
//   const token = await mintAccessToken(signer, { nowS: NOW, claims: { sub: LEAD_ID } });
//   expect(await verify(token, "standard")).toMatchObject({ ok: true });
//   expect(sb.calls.map((c) => c.path)).toEqual(["/auth/v1/.well-known/jwks.json", "/rest/v1/profiles"]);
import { createHmac, randomUUID } from "node:crypto";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet, type JWK, type JWTVerifyGetKey } from "jose";

// ---------------------------------------------------------------------------------------------------------------------------
// Fake project
// ---------------------------------------------------------------------------------------------------------------------------

/** A syntactically valid project ref for a project that does not exist. */
export const TEST_SUPABASE_REF = "unittestref000001";
export const TEST_SUPABASE_URL = `https://${TEST_SUPABASE_REF}.supabase.co`;
export const TEST_ISSUER = `${TEST_SUPABASE_URL}/auth/v1`;
/** Matches /^sb_publishable_[A-Za-z0-9_-]{10,}$/ and says what it is. */
export const TEST_PUBLISHABLE_KEY = "sb_publishable_UNIT_FAKE_NOT_A_REAL_KEY";
/** The public pair and nothing else Supabase-related (AUTH-ENV-06). */
export const TEST_ENV: Readonly<Record<string, string>> = Object.freeze({
  VITE_SUPABASE_URL: TEST_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: TEST_PUBLISHABLE_KEY,
});

/** Fixed user ids (v4 UUIDs). */
export const LEAD_ID = "11111111-1111-4111-8111-111111111111";
export const USER_ID = "22222222-2222-4222-8222-222222222222";
export const STRANGER_ID = "33333333-3333-4333-8333-333333333333";
/** A fixed "now" (epoch seconds) for deterministic tests: 2026-12-15T12:00:00Z. */
export const TEST_NOW_S = 1_797_336_000;

// ---------------------------------------------------------------------------------------------------------------------------
// Keys and tokens
// ---------------------------------------------------------------------------------------------------------------------------

export interface TestSigner {
  readonly kid: string;
  /** Public JWK as Supabase's GET /auth/v1/.well-known/jwks.json lists it. */
  readonly jwk: JWK;
  /** { keys: [jwk] } */
  readonly jwks: JSONWebKeySet;
  /** jose resolver over `jwks` (pass as `jwks` to createVerifier to skip the fake JWKS endpoint). */
  readonly keySet: JWTVerifyGetKey;
  readonly privateKey: CryptoKey;
}

/** A fresh ES256 (P-256) key pair. Pass the same `kid` to two signers to build a "same kid, other key" forgery. */
export async function createTestSigner(kid = "unit-es256-key"): Promise<TestSigner> {
  const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid, alg: "ES256", use: "sig", key_ops: ["verify"] };
  const jwks: JSONWebKeySet = { keys: [jwk] };
  return { kid, jwk, jwks, keySet: createLocalJWKSet(jwks), privateKey };
}

/**
 * The claims of a normal signed-in user, as Supabase puts them in an access token (https://supabase.com/docs/guides/auth/jwt-fields):
 * iss, aud "authenticated", role "authenticated", sub, session_id, aal1, amr password signed in 60 s ago, 900 s lifetime.
 */
export function defaultClaims(nowS = TEST_NOW_S, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    iss: TEST_ISSUER,
    aud: "authenticated",
    role: "authenticated",
    sub: LEAD_ID,
    session_id: "44444444-4444-4444-8444-444444444444",
    aal: "aal1",
    amr: [{ method: "password", timestamp: nowS - 60 }],
    email: "lead@example.test",
    phone: "",
    is_anonymous: false,
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    iat: nowS - 60,
    exp: nowS + 840,
    ...overrides,
  };
}

export interface MintOptions {
  /** Clock for the default claims (epoch seconds). */
  readonly nowS?: number;
  /** Claims merged over the defaults. */
  readonly claims?: Record<string, unknown>;
  /** Claim names to delete after merging (for "missing claim" cases). */
  readonly omit?: readonly string[];
  /** Header fields merged over { alg: "ES256", typ: "JWT", kid }. Use `kid: undefined` via `omitKid`. */
  readonly header?: Record<string, unknown>;
  readonly omitKid?: boolean;
}

/** A really signed ES256 access token. */
export async function mintAccessToken(signer: TestSigner, opts: MintOptions = {}): Promise<string> {
  const claims = defaultClaims(opts.nowS ?? TEST_NOW_S, opts.claims ?? {});
  for (const name of opts.omit ?? []) delete claims[name];
  const header: Record<string, unknown> = { alg: "ES256", typ: "JWT", ...(opts.omitKid ? {} : { kid: signer.kid }), ...(opts.header ?? {}) };
  if (opts.omitKid) delete header.kid;
  return new SignJWT(claims).setProtectedHeader(header as { alg: string }).sign(signer.privateKey);
}

const b64url = (v: string | Buffer): string => Buffer.from(v).toString("base64url");

/** `alg: none` token with an empty signature part ("a.b."), or with any signature text you pass. */
export function unsignedToken(payload: Record<string, unknown> = defaultClaims(), header: Record<string, unknown> = { alg: "none", typ: "JWT" }, signature = ""): string {
  return `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}.${signature}`;
}

/** HS256 token keyed with `secret` (for example the public JWK as text: the classic algorithm-confusion attack). */
export function hs256Token(secret: string, payload: Record<string, unknown> = defaultClaims(), header: Record<string, unknown> = { alg: "HS256", typ: "JWT" }): string {
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  return `${signingInput}.${createHmac("sha256", secret).update(signingInput).digest("base64url")}`;
}

/** Keeps header and signature, replaces the payload (a "payload swapped after signing" forgery). */
export function swapPayload(token: string, patch: Record<string, unknown>): string {
  const [h = "", p = "", s = ""] = token.split(".");
  const payload = JSON.parse(Buffer.from(p, "base64url").toString("utf8")) as Record<string, unknown>;
  return `${h}.${b64url(JSON.stringify({ ...payload, ...patch }))}.${s}`;
}

/** Reads a token's payload without verifying it (test assertions only). */
export function decodePayload(token: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
}

export const newUuid = (): string => randomUUID();

// ---------------------------------------------------------------------------------------------------------------------------
// Fake Supabase endpoints (a recording fetch)
// ---------------------------------------------------------------------------------------------------------------------------

/** How an endpoint answers: normally, with a status code, by throwing (network error), or with an HTML page. */
export type EndpointMode = "ok" | "network" | "html" | number;

export interface RecordedCall {
  readonly method: string;
  readonly url: string;
  /** Path without the query, for example "/rest/v1/profiles". */
  readonly path: string;
  readonly search: string;
  /** Lower-cased header names. */
  readonly headers: Readonly<Record<string, string>>;
}

export interface FakeSupabaseOptions {
  /** Served at /auth/v1/.well-known/jwks.json (several signers = a rotation). Default: none (an empty key set). */
  readonly signers?: readonly TestSigner[];
  readonly signer?: TestSigner;
  /**
   * public.profiles: user id -> role. A value that is an array is returned as the rows verbatim (two rows, odd shapes).
   * The fake applies RLS like Postgres would for `select ... where id = eq.<x>` under `(select auth.uid()) = id`: it returns the
   * row only when <x> equals the bearer token's `sub`. It does not verify the token (PostgREST would): use `profilesMode: 401`.
   */
  readonly profiles?: Record<string, string | readonly unknown[]>;
  readonly jwksMode?: EndpointMode;
  readonly profilesMode?: EndpointMode;
  /** GET /auth/v1/user. "ok" answers { id: <token sub> } unless `authUserId` is set. */
  readonly userMode?: EndpointMode;
  readonly authUserId?: string;
}

export interface FakeSupabase {
  readonly fetch: typeof fetch;
  readonly calls: RecordedCall[];
  /** Mutable: change a role between two requests (AUTH-API-15). */
  readonly profiles: Map<string, string | readonly unknown[]>;
  /** Mutable answers. */
  modes: { jwks: EndpointMode; profiles: EndpointMode; user: EndpointMode };
  /** Calls whose path matches. */
  count(path: string): number;
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export function fakeSupabase(opts: FakeSupabaseOptions = {}): FakeSupabase {
  const signers = opts.signers ?? (opts.signer ? [opts.signer] : []);
  const calls: RecordedCall[] = [];
  const profiles = new Map<string, string | readonly unknown[]>(Object.entries(opts.profiles ?? {}));
  const modes = { jwks: opts.jwksMode ?? "ok", profiles: opts.profilesMode ?? "ok", user: opts.userMode ?? "ok" } as FakeSupabase["modes"];

  const answer = (mode: EndpointMode, ok: () => Response): Response => {
    if (mode === "network") throw new TypeError("fetch failed (fake network error)");
    if (mode === "html") return new Response("<html>paused</html>", { status: 200, headers: { "content-type": "text/html" } });
    if (typeof mode === "number") return json(mode, { code: mode, error_code: "fake_error", msg: "fake" });
    return ok();
  };

  const fakeFetch: typeof fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const headers: Record<string, string> = {};
    req.headers.forEach((v, k) => {
      headers[k.toLowerCase()] = v;
    });
    calls.push({ method: req.method, url: req.url, path: url.pathname, search: url.search, headers });
    if (url.origin !== TEST_SUPABASE_URL) throw new TypeError(`fake supabase: unexpected host ${url.origin}`);
    const bearer = /^Bearer (.+)$/.exec(headers.authorization ?? "")?.[1];

    switch (url.pathname) {
      case "/auth/v1/.well-known/jwks.json":
        return answer(modes.jwks, () => json(200, { keys: signers.map((s) => s.jwk) }));
      case "/rest/v1/profiles":
        return answer(modes.profiles, () => {
          if (!bearer) return json(401, { code: "PGRST301", message: "fake: no token" });
          const sub = String(decodePayload(bearer).sub ?? "");
          const wanted = url.searchParams.get("id") ?? "";
          if (wanted !== `eq.${sub}`) return json(200, []);
          const row = profiles.get(sub);
          if (row === undefined) return json(200, []);
          if (Array.isArray(row)) return json(200, row);
          return json(200, [{ role: row }]);
        });
      case "/auth/v1/user":
        return answer(modes.user, () => {
          if (!bearer) return json(401, { code: 401, error_code: "no_authorization", msg: "fake" });
          return json(200, { id: opts.authUserId ?? decodePayload(bearer).sub, aud: "authenticated", role: "authenticated" });
        });
      default:
        return json(404, { msg: "fake supabase: no such endpoint" });
    }
  };

  return {
    fetch: fakeFetch,
    calls,
    profiles,
    modes,
    count: (path) => calls.filter((c) => c.path === path).length,
  };
}
