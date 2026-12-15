// Unit tests for netlify/functions/_lib/supabase-auth.ts (Juno). Test ids from docs/05-testing-and-accessibility.md §1.3:
// AUTH-API (the verifier's rows), AUTH-ENV, AUTH-APR (#4-#7 and the re-auth constants). All offline: a local ES256 key, a fake
// Supabase behind an injected fetch that records every call. Ported from knowledge/supabase-auth-engineer/examples/02-function-guard-jwt.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkSupabaseEnv,
  createVerifier,
  forbiddenSupabaseEnv,
  hasServiceRoleJwt,
  isRecentSignIn,
  JWKS_CACHE_MAX_AGE_MS,
  JWKS_COOLDOWN_MS,
  lastSignInAt,
  NEGATIVE_ROLE_CACHE_MS,
  publicPairProblem,
  REAUTH_METHODS,
  REAUTH_WINDOW_S,
  REQUIRE_AAL2_AT_APPROVE,
  SKEW_S,
  supabaseProjectOrigin,
  verifyAccessToken,
  type AuthLogEntry,
  type VerifierOptions,
} from "../../../netlify/functions/_lib/supabase-auth.ts";
import type { AuthResult } from "../../../src/types/auth.ts";
import {
  createTestSigner,
  defaultClaims,
  fakeSupabase,
  hs256Token,
  LEAD_ID,
  mintAccessToken,
  STRANGER_ID,
  swapPayload,
  TEST_ENV,
  TEST_NOW_S,
  TEST_PUBLISHABLE_KEY,
  TEST_SUPABASE_URL,
  unsignedToken,
  USER_ID,
  type FakeSupabase,
  type FakeSupabaseOptions,
  type TestSigner,
} from "../../helpers/supabase-test-tokens.ts";

const signer: TestSigner = await createTestSigner();
const otherSigner: TestSigner = await createTestSigner(signer.kid); // same kid, different key

const JWKS = "/auth/v1/.well-known/jwks.json";
const PROFILES = "/rest/v1/profiles";
const USER = "/auth/v1/user";

interface Rig {
  sb: FakeSupabase;
  verify: ReturnType<typeof createVerifier>;
  logs: AuthLogEntry[];
  clock: { now: number };
}

function rig(sbOpts: FakeSupabaseOptions = {}, vOpts: Partial<VerifierOptions> = {}): Rig {
  const sb = fakeSupabase({ signer, profiles: { [LEAD_ID]: "super_admin", [USER_ID]: "user" }, ...sbOpts });
  const logs: AuthLogEntry[] = [];
  const clock = { now: TEST_NOW_S };
  const verify = createVerifier({ env: TEST_ENV, fetch: sb.fetch, now: () => clock.now, log: (e) => logs.push(e), ...vOpts });
  return { sb, verify, logs, clock };
}

const lead = (claims: Record<string, unknown> = {}, extra: Parameters<typeof mintAccessToken>[1] = {}) =>
  mintAccessToken(signer, { ...extra, claims: { sub: LEAD_ID, ...claims } });

const expectFail = (r: AuthResult, status: number, code: string) => {
  expect(r).toEqual({ ok: false, status, code });
};

// ---------------------------------------------------------------------------------------------------------------------------
describe("env guard (AUTH-ENV, console rules §6.1)", () => {
  const FORBIDDEN_NAMES = [
    "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_KEY", "SUPABASE_JWT_SECRET",
    "supabase_secret_key", "VITE_SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SUPABASE_SECRET_KEY", "MY_SERVICE_ROLE", "APP_SERVICE_KEY",
  ];

  it.each(FORBIDDEN_NAMES)("AUTH-ENV-01: %s set (even empty) gives 500 misconfigured before any token work", async (name) => {
    for (const value of ["", "anything"]) {
      const r = rig({}, { env: { ...TEST_ENV, [name]: value } });
      expectFail(await r.verify(await lead(), "standard"), 500, "misconfigured");
      expect(r.sb.calls).toHaveLength(0);
    }
  });

  it("AUTH-ENV-02: a value that CONTAINS sb_secret_ under any name", async () => {
    for (const value of ["sb_secret_abcdefghijkl", "'sb_secret_abcdefghijkl'", "prefix sb_secret_abc"]) {
      const r = rig({}, { env: { ...TEST_ENV, INNOCENT_NAME: value } });
      expectFail(await r.verify(await lead(), "standard"), 500, "misconfigured");
      expect(r.sb.calls).toHaveLength(0);
    }
  });

  it("AUTH-ENV-03: a value that is or contains a service_role JWT", async () => {
    const serviceRole = unsignedToken({ iss: "supabase", role: "service_role", iat: 1, exp: 2 }, { alg: "HS256", typ: "JWT" }, "c2ln");
    expect(hasServiceRoleJwt(serviceRole)).toBe(true);
    expect(hasServiceRoleJwt(`"${serviceRole}"`)).toBe(true);
    for (const value of [serviceRole, `Bearer ${serviceRole}`]) {
      const r = rig({}, { env: { ...TEST_ENV, SOME_KEY: value } });
      expectFail(await r.verify(await lead(), "standard"), 500, "misconfigured");
      expect(r.sb.calls).toHaveLength(0);
    }
  });

  it("AUTH-ENV-03 (F-05): a service_role JWT whose header or payload doesn't start with eyJ is still caught", async () => {
    const b64 = (o: string) => Buffer.from(o).toString("base64url");
    const spaced = `${b64('{ "alg": "HS256", "typ": "JWT" }')}.${b64('{ "iss": "supabase", "role": "service_role" }')}.c2lnbmF0dXJl`;
    const keyOrder = `${b64('{"typ":"JWT","alg":"HS256"}')}.${b64('{\n "role" : "service_role", "iat": 1 }')}.c2lnbmF0dXJl`;
    for (const t of [spaced, keyOrder]) {
      expect(t.split(".").slice(0, 2).some((part) => !part.startsWith("eyJ"))).toBe(true);
      expect(hasServiceRoleJwt(t)).toBe(true);
      expect(hasServiceRoleJwt(`key=${t};`)).toBe(true);
      const r = rig({}, { env: { ...TEST_ENV, INNOCENT: t } });
      expectFail(await r.verify(await lead(), "standard"), 500, "misconfigured");
    }
    const anon = `${b64('{ "alg": "HS256" }')}.${b64('{ "iss": "supabase", "role": "anon" }')}.c2lnbmF0dXJl`;
    expect(hasServiceRoleJwt(anon)).toBe(false);
    expect(forbiddenSupabaseEnv({ ...TEST_ENV, LEGACY_ANON: anon, URL: "https://api.github.com/repos/a.b.c", PATH: "/usr/bin:/bin" })).toEqual([]);
  });

  it("AUTH-ENV-04: publishable key missing, a secret key, a legacy JWT, too short, or padded", async () => {
    const anonJwt = unsignedToken({ iss: "supabase", role: "anon", iat: 1, exp: 2 }, { alg: "HS256", typ: "JWT" }, "c2ln");
    for (const key of [undefined, "", "sb_publishable_", "sb_publishable_short", ` ${TEST_PUBLISHABLE_KEY}`, anonJwt, "sb_secret_abcdefghijkl"]) {
      const env: Record<string, string | undefined> = { VITE_SUPABASE_URL: TEST_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY: key };
      const check = checkSupabaseEnv(env);
      expect(check.ok).toBe(false);
      const r = rig({}, { env });
      expectFail(await r.verify(await lead(), "standard"), 500, "misconfigured");
    }
  });

  it("AUTH-ENV-05: URL missing or not exactly https://<ref>.supabase.co", async () => {
    for (const url of [undefined, "", "http://unittestref000001.supabase.co", `${TEST_SUPABASE_URL}/`, `${TEST_SUPABASE_URL}/rest`,
      "https://unittestref000001.supabase.co:8443", "https://auth.beach-day.example", "https://a.b.supabase.co", "https://user@x.supabase.co",
      `${TEST_SUPABASE_URL}?x=1`]) {
      expect(supabaseProjectOrigin(url)).toBeNull();
      const r = rig({}, { env: { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: TEST_PUBLISHABLE_KEY } });
      expectFail(await r.verify(await lead(), "standard"), 500, "misconfigured");
      expect(r.sb.calls).toHaveLength(0);
    }
  });

  it("AUTH-ENV-06: the public pair alone (and a legacy anon JWT under another name) is not blocked", () => {
    const anonJwt = unsignedToken({ iss: "supabase", role: "anon", iat: 1, exp: 2 }, { alg: "HS256", typ: "JWT" }, "c2ln");
    expect(checkSupabaseEnv(TEST_ENV)).toEqual({ ok: true, supabaseUrl: TEST_SUPABASE_URL, publishableKey: TEST_PUBLISHABLE_KEY });
    expect(forbiddenSupabaseEnv({ ...TEST_ENV, LEGACY_ANON: anonJwt, PATH: "/usr/bin" })).toEqual([]);
    expect(publicPairProblem(TEST_SUPABASE_URL, TEST_PUBLISHABLE_KEY)).toBeNull();
  });

  it("AUTH-ENV-07: the log names the variable, never the value; the result carries only the code", async () => {
    const secret = "sb_secret_DO_NOT_LOG_ME_123";
    const r = rig({}, { env: { ...TEST_ENV, SUPABASE_SECRET_KEY: "x", INNOCENT: secret } });
    const result = await r.verify(await lead(), "standard");
    expect(Object.keys(result).sort()).toEqual(["code", "ok", "status"]);
    expect(r.logs).toHaveLength(1);
    const line = JSON.stringify(r.logs[0]);
    expect(line).toContain("SUPABASE_SECRET_KEY");
    expect(line).toContain("INNOCENT");
    expect(line).not.toContain(secret);
    const check = checkSupabaseEnv({ ...TEST_ENV, INNOCENT: secret });
    expect(JSON.stringify(check)).not.toContain(secret);
  });

  it("the production verifier reads process.env on every call and fails closed with no network", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("VITE_SUPABASE_URL", TEST_SUPABASE_URL);
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", TEST_PUBLISHABLE_KEY);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    expectFail(await verifyAccessToken(await lead(), "standard"), 500, "misconfigured");
    vi.unstubAllEnvs();
    vi.stubEnv("VITE_SUPABASE_URL", "http://wrong.example");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", TEST_PUBLISHABLE_KEY);
    expectFail(await verifyAccessToken(await lead(), "standard"), 500, "misconfigured");
    expect(spy).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]?.[0])).toContain("SUPABASE_SERVICE_ROLE_KEY");
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------------------------------------
describe("token checks (AUTH-API rows the verifier answers)", () => {
  it("AUTH-API-02: an empty token is no_token, with zero outbound calls", async () => {
    const r = rig();
    expectFail(await r.verify("", "standard"), 401, "no_token");
    expect(r.sb.calls).toHaveLength(0);
  });

  it("AUTH-API-03: malformed tokens are invalid_token with zero outbound calls", async () => {
    const r = rig();
    const good = await lead();
    for (const t of ["abc", "a.b", "a.b.c.d", `${good}.x`, "e30.e30.", "!!.!!.!!", "bm90anNvbg.bm90anNvbg.c2ln", "x".repeat(9000) + ".a.b", " " + good]) {
      expectFail(await r.verify(t, "standard"), 401, "invalid_token");
    }
    expect(r.sb.calls).toHaveLength(0);
  });

  it("AUTH-API-04: expired beyond the clock tolerance is refused; within it, accepted", async () => {
    const r = rig();
    expectFail(await r.verify(await lead({ exp: TEST_NOW_S - 6 }), "standard"), 401, "invalid_token");
    expect((await r.verify(await lead({ exp: TEST_NOW_S - 4 }), "standard")).ok).toBe(true);
  });

  it("AUTH-API-05: wrong iss (other project, other host, trailing slash, legacy 'supabase')", async () => {
    const r = rig();
    for (const iss of ["https://otherref00000001.supabase.co/auth/v1", "https://evil.example/auth/v1", `${TEST_SUPABASE_URL}/auth/v1/`, "supabase", TEST_SUPABASE_URL]) {
      expectFail(await r.verify(await lead({ iss }), "standard"), 401, "invalid_token");
    }
    expect(r.sb.count(PROFILES)).toBe(0);
  });

  it("AUTH-API-06: wrong aud; an array that includes authenticated is accepted", async () => {
    const r = rig();
    for (const aud of ["anon", "service_role", "other-app", ["anon", "other"], []]) {
      expectFail(await r.verify(await lead({ aud }), "standard"), 401, "invalid_token");
    }
    expectFail(await r.verify(await lead({}, { omit: ["aud"] }), "standard"), 401, "invalid_token");
    expect((await r.verify(await lead({ aud: ["authenticated", "other"] }), "standard")).ok).toBe(true);
  });

  it("AUTH-API-07: alg none, HS256 keyed with the public key (with and without kid), RS256, no kid: refused with ZERO outbound calls", async () => {
    const r = rig();
    const claims = defaultClaims(TEST_NOW_S, { sub: LEAD_ID });
    const publicKeyText = JSON.stringify(signer.jwk);
    const tokens = [
      unsignedToken(claims),
      unsignedToken(claims, { alg: "none", kid: signer.kid }),
      unsignedToken(claims, { alg: "NONE", kid: signer.kid }, "c2ln"),
      hs256Token(publicKeyText, claims),
      hs256Token(publicKeyText, claims, { alg: "HS256", typ: "JWT", kid: signer.kid }),
      hs256Token("the-legacy-jwt-secret", claims, { alg: "HS256", typ: "JWT", kid: signer.kid }),
      swapPayload(await lead(), {}).replace(/^[^.]+/, Buffer.from(JSON.stringify({ alg: "RS256", kid: signer.kid })).toString("base64url")),
      await lead({}, { omitKid: true }),
      await lead({}, { header: { kid: "" } }),
    ];
    for (const t of tokens) expectFail(await r.verify(t, "approve"), 401, "invalid_token");
    expect(r.sb.calls).toHaveLength(0);
  });

  it("AUTH-API-08: same kid but another key, unknown kid, payload swapped after signing", async () => {
    const r = rig();
    expectFail(await r.verify(await mintAccessToken(otherSigner, { claims: { sub: LEAD_ID } }), "standard"), 401, "invalid_token");
    expectFail(await r.verify(await lead({}, { header: { kid: "unknown-kid" } }), "standard"), 401, "invalid_token");
    expectFail(await r.verify(swapPayload(await mintAccessToken(signer, { claims: { sub: USER_ID } }), { sub: LEAD_ID }), "standard"), 401, "invalid_token");
    expect(r.sb.count(PROFILES)).toBe(0);
  });

  it("AUTH-API-09: role claim anon, service_role, supabase_admin, missing; is_anonymous true", async () => {
    const r = rig();
    for (const role of ["anon", "service_role", "supabase_admin", "super_admin"]) {
      expectFail(await r.verify(await lead({ role }), "standard"), 401, "invalid_token");
    }
    expectFail(await r.verify(await lead({}, { omit: ["role"] }), "standard"), 401, "invalid_token");
    expectFail(await r.verify(await lead({ is_anonymous: true }), "standard"), 401, "invalid_token");
    expect(r.sb.count(PROFILES)).toBe(0);
  });

  it("AUTH-API-10: a sub that is not a UUID never reaches the Data API", async () => {
    const r = rig();
    for (const sub of ["1' or '1'='1", "lead", LEAD_ID + "x", 42]) {
      expectFail(await r.verify(await lead({ sub }), "standard"), 401, "invalid_token");
    }
    expectFail(await r.verify(await lead({}, { omit: ["sub"] }), "standard"), 401, "invalid_token");
    expect(r.sb.count(PROFILES)).toBe(0);
  });

  it("session_id missing, malformed, or the nil UUID (any case) is refused before any Data API or Auth call (AUTH-APR-14)", async () => {
    const r = rig();
    for (const session_id of ["", "not-a-uuid", "00000000-0000-0000-0000-000000000000", 7]) {
      expectFail(await r.verify(await lead({ session_id }), "approve"), 401, "invalid_token");
    }
    expectFail(await r.verify(await lead({}, { omit: ["session_id"] }), "approve"), 401, "invalid_token");
    expect(r.sb.count(PROFILES)).toBe(0);
    expect(r.sb.count(USER)).toBe(0);
  });

  it("aal must be aal1 or aal2", async () => {
    const r = rig();
    expectFail(await r.verify(await lead({}, { omit: ["aal"] }), "standard"), 401, "invalid_token");
    expectFail(await r.verify(await lead({ aal: "aal3" }), "standard"), 401, "invalid_token");
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
describe("role from public.profiles with the caller's token", () => {
  it("AUTH-API-14: super_admin passes with one Data API read carrying the caller's token and the publishable key", async () => {
    const r = rig();
    const token = await lead({ aal: "aal2", amr: [{ method: "password", timestamp: TEST_NOW_S - 100 }, { method: "totp", timestamp: TEST_NOW_S - 50 }] });
    const result = await r.verify(token, "standard");
    expect(result).toEqual({
      ok: true,
      caller: { userId: LEAD_ID, sessionId: "44444444-4444-4444-8444-444444444444", role: "super_admin", aal: "aal2", lastSignInAt: TEST_NOW_S - 50, expiresAt: TEST_NOW_S + 840 },
    });
    expect(r.sb.calls.map((c) => c.path)).toEqual([JWKS, PROFILES]);
    const read = r.sb.calls[1]!;
    expect(read.search).toBe(`?select=role&id=eq.${LEAD_ID}`);
    expect(read.headers.authorization).toBe(`Bearer ${token}`);
    expect(read.headers.apikey).toBe(TEST_PUBLISHABLE_KEY);
    for (const c of r.sb.calls) expect(JSON.stringify(c.headers)).not.toMatch(/sb_secret_|service_role/);
    expect(r.logs).toHaveLength(0);
  });

  it("AUTH-API-11: role user is 403 not_super_admin", async () => {
    const r = rig();
    expectFail(await r.verify(await mintAccessToken(signer, { claims: { sub: USER_ID } }), "standard"), 403, "not_super_admin");
  });

  it("AUTH-API-12: no row, two rows, an unknown role, odd shapes: all 403 not_super_admin", async () => {
    const cases: Array<string | readonly unknown[]> = [[], [{ role: "super_admin" }, { role: "super_admin" }], "admin", [{}], [null], ["super_admin"], [{ role: ["super_admin"] }]];
    for (const row of cases) {
      const r = rig({ profiles: { [LEAD_ID]: row } });
      expectFail(await r.verify(await lead(), "standard"), 403, "not_super_admin");
    }
    const none = rig({ profiles: {} });
    expectFail(await none.verify(await lead(), "standard"), 403, "not_super_admin");
    for (const body of [{ role: "super_admin" }, "super_admin", null]) {
      const r = rig();
      const fetchObject: typeof fetch = async (input, init) =>
        new URL(new Request(input, init).url).pathname === PROFILES ? new Response(JSON.stringify(body), { status: 200 }) : r.sb.fetch(input, init);
      const v = createVerifier({ env: TEST_ENV, fetch: fetchObject, now: () => TEST_NOW_S, log: () => undefined });
      expectFail(await v(await lead(), "standard"), 403, "not_super_admin");
    }
  });

  it("AUTH-API-13: role claims in user_metadata, app_metadata, roles or user_role do nothing", async () => {
    const r = rig();
    const forged = await mintAccessToken(signer, {
      claims: { sub: USER_ID, user_metadata: { role: "super_admin" }, app_metadata: { role: "super_admin" }, roles: ["super_admin"], user_role: "super_admin" },
    });
    expectFail(await r.verify(forged, "standard"), 403, "not_super_admin");
  });

  it("AUTH-API-15: demotion takes effect on the next request (an allow is never cached)", async () => {
    const r = rig();
    const token = await lead();
    expect((await r.verify(token, "standard")).ok).toBe(true);
    r.sb.profiles.set(LEAD_ID, "user");
    expectFail(await r.verify(token, "standard"), 403, "not_super_admin");
  });

  it("AUTH-API-24: deny-only role cache: at most one Data API read per 60 s per sub; promotion within 60 s", async () => {
    expect(NEGATIVE_ROLE_CACHE_MS).toBe(60_000);
    const r = rig();
    const token = await mintAccessToken(signer, { claims: { sub: USER_ID } });
    for (let i = 0; i < 5; i++) expectFail(await r.verify(token, "standard"), 403, "not_super_admin");
    expect(r.sb.count(PROFILES)).toBe(1);
    r.sb.profiles.set(USER_ID, "super_admin");
    r.clock.now += 59;
    expectFail(await r.verify(token, "standard"), 403, "not_super_admin");
    expect(r.sb.count(PROFILES)).toBe(1);
    r.clock.now += 2;
    expect((await r.verify(token, "standard")).ok).toBe(true);
    expect(r.sb.count(PROFILES)).toBe(2);
    // The cache never outlives 60 s, whatever a caller asks for, and a cached deny still needs a valid token first.
    const long = rig({}, { negativeRoleCacheMs: 3_600_000 });
    const t2 = await mintAccessToken(signer, { claims: { sub: STRANGER_ID } });
    await long.verify(t2, "standard");
    long.sb.profiles.set(STRANGER_ID, "super_admin");
    long.clock.now += 61;
    expect((await long.verify(await mintAccessToken(signer, { nowS: long.clock.now, claims: { sub: STRANGER_ID } }), "standard")).ok).toBe(true);
    expectFail(await r.verify(swapPayload(token, { exp: TEST_NOW_S + 9999 }), "standard"), 401, "invalid_token");
  });

  it("AUTH-API-16: Data API unreachable, 5xx, 403 or non-JSON gives 503 auth_unavailable", async () => {
    for (const mode of ["network", 500, 502, 503, 403, "html"] as const) {
      const r = rig({ profilesMode: mode });
      expectFail(await r.verify(await lead(), "standard"), 503, "auth_unavailable");
    }
  });

  it("AUTH-API-17: the Data API answering 401 gives 401 invalid_token", async () => {
    const r = rig({ profilesMode: 401 });
    expectFail(await r.verify(await lead(), "standard"), 401, "invalid_token");
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
describe("JWKS (AUTH-API-18, auth.md §5 cache rules)", () => {
  it("unreachable, 5xx, or HTML JWKS gives 503; an empty key set (signing keys not enabled) gives 401; never ok", async () => {
    for (const mode of ["network", 500, 404, "html"] as const) {
      const r = rig({ jwksMode: mode });
      expectFail(await r.verify(await lead(), "standard"), 503, "auth_unavailable");
      expect(r.sb.count(PROFILES)).toBe(0);
    }
    const empty = rig({ signers: [] });
    expectFail(await empty.verify(await lead(), "standard"), 401, "invalid_token");
  });

  it("the key set is fetched once and cached; an unknown kid refetches at most once per cooldown", async () => {
    expect(JWKS_CACHE_MAX_AGE_MS).toBe(600_000);
    expect(JWKS_COOLDOWN_MS).toBe(30_000);
    const r = rig();
    const token = await lead();
    for (let i = 0; i < 3; i++) expect((await r.verify(token, "standard")).ok).toBe(true);
    expect(r.sb.count(JWKS)).toBe(1);
    // Right after a fetch the set is cooling down, so forged kids do not refetch.
    for (let i = 0; i < 5; i++) expectFail(await r.verify(await lead({}, { header: { kid: `forged-${i}` } }), "standard"), 401, "invalid_token");
    expect(r.sb.count(JWKS)).toBe(1);
  });

  it("a key rotation is picked up through the remote set (new kid after the cooldown)", async () => {
    // jose's cache and cooldown read Date.now(); fake only Date so fetch timeouts keep real timers.
    vi.useFakeTimers({ now: TEST_NOW_S * 1000, toFake: ["Date"] });
    try {
      const rotated = await createTestSigner("rotated-key");
      const served: TestSigner[] = [signer];
      const r = rig({ signers: served });
      expect((await r.verify(await lead(), "standard")).ok).toBe(true);
      // The project adds a new signing key and tokens signed with it start arriving.
      served.push(rotated);
      const fresh = await mintAccessToken(rotated, { claims: { sub: LEAD_ID } });
      expectFail(await r.verify(fresh, "standard"), 401, "invalid_token"); // inside the 30 s cooldown: no refetch
      expect(r.sb.count(JWKS)).toBe(1);
      vi.setSystemTime((TEST_NOW_S + 31) * 1000);
      expect((await r.verify(fresh, "standard")).ok).toBe(true); // cooldown over: one refetch finds the new kid
      expect(r.sb.count(JWKS)).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
describe("approve level, console rules §1 #4-#7 (AUTH-APR)", () => {
  it("AUTH-APR-03 constants are pinned (a change is a visible diff Ward reviews)", () => {
    expect(REAUTH_WINDOW_S).toBe(600);
    expect(SKEW_S).toBe(30);
    expect([...REAUTH_METHODS]).toEqual(["password", "oauth", "totp", "mfa/phone", "mfa/webauthn", "passkey"]);
    expect(REQUIRE_AAL2_AT_APPROVE).toBe(false); // lead decision L2 still open: flip only with the lead's answer
  });

  it("standard never calls the Auth server; approve calls it once, after the profile read", async () => {
    const r = rig();
    const token = await lead();
    expect((await r.verify(token, "standard")).ok).toBe(true);
    expect(r.sb.count(USER)).toBe(0);
    expect((await r.verify(token, "approve")).ok).toBe(true);
    expect(r.sb.calls.map((c) => c.path)).toEqual([JWKS, PROFILES, PROFILES, USER]);
    const call = r.sb.calls[3]!;
    expect(call.headers.authorization).toBe(`Bearer ${token}`);
    expect(call.headers.apikey).toBe(TEST_PUBLISHABLE_KEY);
  });

  it("AUTH-APR-03: the re-auth window boundary is 600 s accepted, 601 s refused, with no Auth-server call", async () => {
    const r = rig();
    expect((await r.verify(await lead({ amr: [{ method: "password", timestamp: TEST_NOW_S - 600 }] }), "approve")).ok).toBe(true);
    const before = r.sb.count(USER);
    expectFail(await r.verify(await lead({ amr: [{ method: "password", timestamp: TEST_NOW_S - 601 }] }), "approve"), 401, "reauth_required");
    expect(r.sb.count(USER)).toBe(before);
    // The same stale token is fine for standard routes.
    expect((await r.verify(await lead({ amr: [{ method: "password", timestamp: TEST_NOW_S - 601 }] }), "standard")).ok).toBe(true);
  });

  it("AUTH-APR-04: the newest qualifying amr entry counts; a refresh does not renew it", async () => {
    const r = rig();
    const amr = [{ method: "password", timestamp: TEST_NOW_S - 5000 }, { method: "oauth", timestamp: TEST_NOW_S - 10 }, { method: "token_refresh", timestamp: TEST_NOW_S }];
    expect(lastSignInAt(amr)).toBe(TEST_NOW_S - 10);
    expect((await r.verify(await lead({ amr }), "approve")).ok).toBe(true);
    const refreshedOnly = [{ method: "password", timestamp: TEST_NOW_S - 5000 }, { method: "token_refresh", timestamp: TEST_NOW_S }];
    expectFail(await r.verify(await lead({ amr: refreshedOnly, iat: TEST_NOW_S }), "approve"), 401, "reauth_required");
  });

  it("AUTH-APR-16: token_refresh, recovery, otp, magiclink, email/signup, legacy strings never count; > SKEW_S in the future refused; fresh TOTP passes", async () => {
    const r = rig();
    for (const method of ["token_refresh", "recovery", "otp", "magiclink", "email/signup", "invite", "anonymous", "mfa/recovery_code"]) {
      expectFail(await r.verify(await lead({ amr: [{ method, timestamp: TEST_NOW_S - 1 }] }), "approve"), 401, "reauth_required");
    }
    expectFail(await r.verify(await lead({ amr: ["password"] }), "approve"), 401, "reauth_required");
    expectFail(await r.verify(await lead({}, { omit: ["amr"] }), "approve"), 401, "reauth_required");
    expectFail(await r.verify(await lead({ amr: [{ method: "password", timestamp: String(TEST_NOW_S) }] }), "approve"), 401, "reauth_required");
    expect((await r.verify(await lead({ amr: [{ method: "password", timestamp: TEST_NOW_S + 30 }] }), "approve")).ok).toBe(true);
    expectFail(await r.verify(await lead({ amr: [{ method: "password", timestamp: TEST_NOW_S + 31 }] }), "approve"), 401, "reauth_required");
    expect((await r.verify(await lead({ aal: "aal2", amr: [{ method: "password", timestamp: TEST_NOW_S - 4000 }, { method: "totp", timestamp: TEST_NOW_S - 5 }] }), "approve")).ok).toBe(true);
    expect(isRecentSignIn(null, TEST_NOW_S)).toBe(false);
  });

  it("AUTH-APR-17: with MFA required, aal1 gives mfa_required and no Auth-server call; aal2 passes", async () => {
    const r = rig({}, { requireAal2AtApprove: true });
    expectFail(await r.verify(await lead({ aal: "aal1" }), "approve"), 401, "mfa_required");
    expect(r.sb.count(USER)).toBe(0);
    expect((await r.verify(await lead({ aal: "aal2" }), "approve")).ok).toBe(true);
    expect((await r.verify(await lead({ aal: "aal1" }), "standard")).ok).toBe(true);
    const off = rig();
    expect((await off.verify(await lead({ aal: "aal1" }), "approve")).ok).toBe(true);
  });

  it("AUTH-APR-01: the Auth server refusing the session (403 session_not_found, 401) gives 401 invalid_token", async () => {
    for (const mode of [403, 401, 404, 400] as const) {
      const r = rig({ userMode: mode });
      expectFail(await r.verify(await lead(), "approve"), 401, "invalid_token");
    }
  });

  it("AUTH-APR-02: the Auth server unreachable, 429 or 5xx gives 503 auth_unavailable", async () => {
    for (const mode of ["network", 429, 500, 503, "html"] as const) {
      const r = rig({ userMode: mode });
      expectFail(await r.verify(await lead(), "approve"), 503, "auth_unavailable");
    }
  });

  it("AUTH-APR-15: getUser returning another user's id gives 401", async () => {
    const r = rig({ authUserId: STRANGER_ID });
    expectFail(await r.verify(await lead(), "approve"), 401, "invalid_token");
  });

  it("AUTH-APR-08 / AUTH-APR-19 order inside the verifier: role before re-auth, re-auth before MFA, MFA before the Auth server", async () => {
    const r = rig({ userMode: 500 }, { requireAal2AtApprove: true });
    const stale = [{ method: "password", timestamp: TEST_NOW_S - 9999 }];
    expectFail(await r.verify(await mintAccessToken(signer, { claims: { sub: USER_ID, amr: stale } }), "approve"), 403, "not_super_admin");
    expectFail(await r.verify(await lead({ amr: stale, aal: "aal1" }), "approve"), 401, "reauth_required");
    expectFail(await r.verify(await lead({ aal: "aal1" }), "approve"), 401, "mfa_required");
    expect(r.sb.count(USER)).toBe(0);
    expectFail(await r.verify(await lead({ aal: "aal2" }), "approve"), 503, "auth_unavailable");
    expect(r.sb.count(USER)).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
describe("contract codes only (AUTH-API-25) and logs", () => {
  it("every refusal is exactly { ok, status, code } with a contract code, and no log line holds a token", async () => {
    const allowed = new Set(["no_token", "invalid_token", "reauth_required", "mfa_required", "not_super_admin", "auth_unavailable", "misconfigured"]);
    const results: AuthResult[] = [];
    const tokens: string[] = [];
    const logs: AuthLogEntry[] = [];
    const run = async (opts: FakeSupabaseOptions, vOpts: Partial<VerifierOptions>, token: string, level: "standard" | "approve") => {
      const r = rig(opts, vOpts);
      tokens.push(token);
      results.push(await r.verify(token, level));
      logs.push(...r.logs);
    };
    await run({}, {}, "", "standard");
    await run({}, {}, "a.b.c", "standard");
    await run({}, {}, await lead({ iss: "https://evil.example/auth/v1" }), "standard");
    await run({}, {}, await mintAccessToken(signer, { claims: { sub: USER_ID } }), "standard");
    await run({ profilesMode: "network" }, {}, await lead(), "standard");
    await run({}, { env: { ...TEST_ENV, SUPABASE_JWT_SECRET: "" } }, await lead(), "standard");
    await run({}, {}, await lead({ amr: [] }), "approve");
    await run({}, { requireAal2AtApprove: true }, await lead(), "approve");
    await run({ userMode: 403 }, {}, await lead(), "approve");
    for (const res of results) {
      expect(res.ok).toBe(false);
      if (res.ok) continue;
      expect(Object.keys(res).sort()).toEqual(["code", "ok", "status"]);
      expect(allowed.has(res.code)).toBe(true);
    }
    expect(new Set(results.map((x) => (x.ok ? "" : x.code))).size).toBe(7);
    const logText = JSON.stringify(logs);
    for (const t of tokens.filter((t) => t.length > 10)) expect(logText).not.toContain(t);
    expect(logText).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/);
  });

  it("a throwing logger never changes the answer", async () => {
    const r = rig({}, { log: () => { throw new Error("log sink down"); } });
    expectFail(await r.verify("", "standard"), 401, "no_token");
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
describe("AUTH-API-90 canary: why the guard never relies on getClaims() alone (pinned supabase-js)", () => {
  // When either case fails after a supabase-js upgrade, re-read auth.md §5 before changing the guard. Ported from
  // knowledge/supabase-auth-engineer/examples/02-function-guard-jwt ("FACT" tests).
  const client = async (sb: FakeSupabase) => {
    const { createClient } = await import("@supabase/supabase-js");
    return createClient(TEST_SUPABASE_URL, TEST_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: sb.fetch },
    });
  };

  it("AUTH-API-90 (a): getClaims() accepts a wrong iss and aud (signature and exp only), with no network call", async () => {
    const sb = fakeSupabase({ signer });
    const token = await mintAccessToken(signer, { nowS: Math.floor(Date.now() / 1000), claims: { iss: "https://evil.example/auth/v1", aud: "some-other-app" } });
    const { data, error } = await (await client(sb)).auth.getClaims(token, { jwks: signer.jwks as { keys: never[] } });
    expect(error).toBeNull();
    expect(data?.claims.iss).toBe("https://evil.example/auth/v1");
    expect(sb.calls).toHaveLength(0);
    // Our verifier refuses the same token.
    const r = rig();
    expectFail(await r.verify(await lead({ iss: "https://evil.example/auth/v1", aud: "some-other-app" }), "standard"), 401, "invalid_token");
  });

  it("AUTH-API-90 (b): getClaims() sends an HS256 token to GET /auth/v1/user instead of refusing it locally", async () => {
    const sb = fakeSupabase({ signer, userMode: 401 });
    const token = hs256Token("y".repeat(40), defaultClaims(Math.floor(Date.now() / 1000), { sub: LEAD_ID }));
    const { data, error } = await (await client(sb)).auth.getClaims(token, { jwks: signer.jwks as { keys: never[] } });
    expect(data).toBeNull();
    expect(error).toBeTruthy();
    expect(sb.calls.map((c) => c.path)).toEqual([USER]);
    // Our verifier refuses it from the header, with zero calls (AUTH-API-07).
    const r = rig();
    expectFail(await r.verify(token, "standard"), 401, "invalid_token");
    expect(r.sb.calls).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
describe("AUTH-RLS-16: grants and policies on the real project (manual, once; doc 05 §1.7 check 6)", () => {
  // PGlite has no Supabase default privileges, so the live project is checked by hand after `supabase/migrations/` is applied.
  // Run in the Supabase SQL editor (read-only) and compare with the repo-side expectations asserted below:
  //   select grantee, privilege_type from information_schema.role_table_grants
  //     where table_schema = 'public' and table_name = 'profiles' and grantee in ('anon', 'authenticated', 'public', 'service_role')
  //     order by 1, 2;
  //   → exactly one row: authenticated | SELECT
  //   select policyname, cmd, roles, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'profiles';
  //   → exactly one row: SELECT, {authenticated}, qual (( SELECT auth.uid() AS uid) = id), with_check null
  //   select relrowsecurity from pg_class where oid = 'public.profiles'::regclass;   → true
  // Record the output in the setup record (auth.md §14 step 9). Owner of the run: the lead, with Tess; reviewer: Ward.
  const migration = readFileSync(join(import.meta.dirname, "../../../supabase/migrations/20261214202923_profiles.sql"), "utf8");
  const sql = migration.replace(/--.*$/gm, "");

  it("AUTH-RLS-16 (repo side): the migration declares exactly what the live check expects", () => {
    expect(sql).toMatch(/revoke all on table public\.profiles from public, anon, authenticated, service_role;/);
    expect(sql.match(/\bgrant\s+[a-z ,]+\s+on table public\.profiles/gi)).toEqual(["grant select on table public.profiles"]);
    expect(sql).toMatch(/alter table public\.profiles enable row level security;/);
    expect(sql.match(/create policy/gi)).toHaveLength(1);
    expect(sql).toMatch(/for select\s+to authenticated\s+using \(\s*\(select auth\.uid\(\)\) = id\s*\)/i);
  });

  it.skip("AUTH-RLS-16 (live): run the three catalog queries above on the real project; manual by design, never in CI", () => {});
});
