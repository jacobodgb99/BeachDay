// Unit tests for src/auth/** (Juno): the real supabase-js 2.120.0 client against a fake Supabase Auth server (an injected fetch
// that records every call) and an in-memory storage. Node environment: location and history are small fakes.
// Covers SEC-05 (PKCE fixed), AUTH-RED (safeNext, exact redirect URLs), the /auth/callback and /auth/confirm rules
// (strip the URL, verify only, Ward's D7 sign-outs), the sign-out scopes and the error kinds of Wren's error map.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient, SupportedStorage } from "@supabase/supabase-js";
import { afterEach, describe, expect, it } from "vitest";
import { createAuthApi, type AuthApi } from "../../../src/auth/api.ts";
import { AUTH_CLIENT_OPTIONS, createAuthClient } from "../../../src/auth/client.ts";
import { AUTH_CALLBACK_PATH, AUTH_CONFIRM_PATH, PASSWORD_MIN_LENGTH, publicConfigFrom, SIGN_UP_OPEN } from "../../../src/auth/config.ts";
import { oauthReturnErrorKind, toAuthErrorKind } from "../../../src/auth/errors.ts";
import { emailRedirectTo, oauthRedirectTo, safeNext } from "../../../src/auth/redirects.ts";
import { TEST_PUBLISHABLE_KEY, TEST_SUPABASE_REF, TEST_SUPABASE_URL, unsignedToken } from "../../helpers/supabase-test-tokens.ts";

const ORIGIN = "https://beach-day.example";
const STORAGE_KEY = `sb-${TEST_SUPABASE_REF}-auth-token`;
const USER = { id: "11111111-1111-4111-8111-111111111111", email: "lead@example.test", password: "a long example passphrase" };

// ---------------------------------------------------------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------------------------------------------------------

interface Call { method: string; path: string; query: URLSearchParams; body: Record<string, unknown> | null; headers: Record<string, string> }
type Fail = "network" | number;

function memoryStorage(): SupportedStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

function session(n = 1) {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: unsignedToken({ sub: USER.id, role: "authenticated", aud: "authenticated", exp: now + 900, n }, { alg: "ES256", kid: "k" }, "c2ln"),
    token_type: "bearer", expires_in: 900, expires_at: now + 900, refresh_token: `refresh-${n}`,
    user: { id: USER.id, aud: "authenticated", role: "authenticated", email: USER.email, app_metadata: {}, user_metadata: {}, created_at: "2026-12-01T00:00:00Z" },
  };
}

/** A small fake of the Auth server: just enough of GoTrue's answers for auth-js 2.120.0. */
function fakeAuthServer() {
  const calls: Call[] = [];
  const hooks: { onCall?: (c: Call) => void } = {};
  const fail: Partial<Record<string, Fail>> = {}; // key: "METHOD /path" (logout keyed by scope: "POST /logout?scope=global")
  let sessions = 0;
  const err = (status: number, error_code: string) => new Response(JSON.stringify({ code: status, error_code, msg: `fake ${error_code}` }), { status, headers: { "content-type": "application/json" } });
  const ok = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetchImpl: typeof fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const text = req.method === "GET" || req.method === "HEAD" ? "" : await req.text();
    const body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    const headers: Record<string, string> = {};
    req.headers.forEach((v, k) => (headers[k] = v));
    const path = url.pathname.replace(/^\/auth\/v1/, "");
    calls.push({ method: req.method, path, query: url.searchParams, body, headers });
    hooks.onCall?.(calls[calls.length - 1]!);
    expect(url.origin).toBe(TEST_SUPABASE_URL);
    const key = path === "/logout" ? `POST /logout?scope=${url.searchParams.get("scope")}` : `${req.method} ${path}`;
    const f = fail[key];
    if (f === "network") throw new TypeError("fetch failed");
    if (typeof f === "number") return err(f, f === 429 ? "over_request_rate_limit" : f >= 500 ? "unexpected_failure" : "otp_expired");
    switch (`${req.method} ${path}`) {
      case "POST /token": {
        const grant = url.searchParams.get("grant_type");
        if (grant === "password") return body?.email === USER.email && body?.password === USER.password ? ok(session(++sessions)) : err(400, "invalid_credentials");
        if (grant === "pkce") return body?.auth_code === "good-code" && typeof body?.code_verifier === "string" ? ok(session(++sessions)) : err(400, "flow_state_not_found");
        if (grant === "refresh_token") return ok(session(++sessions));
        return err(400, "validation_failed");
      }
      case "POST /signup": return ok({ id: USER.id, aud: "authenticated", role: "authenticated", email: body?.email, app_metadata: {}, user_metadata: {}, created_at: "2026-12-01T00:00:00Z", identities: [] });
      case "POST /resend": case "POST /recover": return ok({});
      case "POST /verify": {
        const good = body?.token_hash === "goodhash1234" || body?.token === "123456";
        return good ? ok(session(++sessions)) : err(403, "otp_expired");
      }
      case "GET /user": case "PUT /user": return ok(session().user);
      case "POST /logout": return ok(null, 204);
      default: return err(404, "not_found");
    }
  };
  return { fetch: fetchImpl, calls, fail, hooks, paths: () => calls.map((c) => `${c.method} ${c.path}${c.path === "/logout" || c.path === "/token" ? `?${c.query}` : ""}`) };
}

function fakePage(href: string) {
  const u = new URL(href);
  const replaced: string[] = [];
  const location = { origin: u.origin, href: u.href, pathname: u.pathname };
  const history = {
    state: null as unknown,
    replaceState(_d: unknown, _u: string, url?: string | URL | null) {
      replaced.push(String(url));
      const next = new URL(String(url), location.origin);
      location.href = next.href;
      location.pathname = next.pathname;
    },
  };
  return { location, history, replaced, setHref(h: string) { const n = new URL(h); location.href = n.href; location.pathname = n.pathname; } };
}

const clients: SupabaseClient[] = [];
afterEach(async () => {
  for (const c of clients.splice(0)) await c.auth.stopAutoRefresh();
});

function setup(href = `${ORIGIN}/`, opts: { online?: boolean; signUpOpen?: boolean; storage?: ReturnType<typeof memoryStorage> } = {}) {
  const server = fakeAuthServer();
  const storage = opts.storage ?? memoryStorage();
  const client = createAuthClient({ url: TEST_SUPABASE_URL, publishableKey: TEST_PUBLISHABLE_KEY }, { fetch: server.fetch, storage });
  clients.push(client);
  const page = fakePage(href);
  const online = { value: opts.online ?? true };
  const api: AuthApi = createAuthApi({
    client, location: page.location, history: page.history, isOnline: () => online.value,
    ...(opts.signUpOpen === undefined ? {} : { signUpOpen: opts.signUpOpen }),
  });
  return { api, server, storage, page, online, client };
}

async function signedIn(href = `${ORIGIN}/`) {
  const s = setup(href);
  expect(await s.api.signInWithPassword(USER.email, USER.password)).toEqual({ ok: true });
  s.server.calls.length = 0;
  return s;
}

// ---------------------------------------------------------------------------------------------------------------------------
describe("client options (SEC-05) and configuration", () => {
  it("PKCE is fixed, URL detection is off, the session persists and refreshes", () => {
    expect(AUTH_CLIENT_OPTIONS).toEqual({ flowType: "pkce", detectSessionInUrl: false, persistSession: true, autoRefreshToken: true });
    expect(Object.isFrozen(AUTH_CLIENT_OPTIONS)).toBe(true);
  });

  it("Continue with Google starts a real PKCE flow to exactly /auth/callback, with the verifier kept in this browser", async () => {
    const { api, storage, server } = setup();
    const r = await api.continueWithGoogle();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const url = new URL(r.url);
    expect(url.origin + url.pathname).toBe(`${TEST_SUPABASE_URL}/auth/v1/authorize`);
    expect(url.searchParams.get("provider")).toBe("google");
    expect(url.searchParams.get("redirect_to")).toBe(`${ORIGIN}/auth/callback`);
    expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get("code_challenge_method")?.toLowerCase()).toBe("s256");
    expect(storage.map.has(`${STORAGE_KEY}-code-verifier`)).toBe(true);
    expect(server.calls).toHaveLength(0); // a top-level navigation, not a fetch (no CSP connect-src needed)
  });

  it("the public pair must be a project URL and a publishable key; anything else means not configured", () => {
    expect(publicConfigFrom(TEST_SUPABASE_URL, TEST_PUBLISHABLE_KEY)).toEqual({ url: TEST_SUPABASE_URL, publishableKey: TEST_PUBLISHABLE_KEY });
    for (const [u, k] of [[undefined, TEST_PUBLISHABLE_KEY], [`${TEST_SUPABASE_URL}/`, TEST_PUBLISHABLE_KEY], ["http://x.supabase.co", TEST_PUBLISHABLE_KEY],
      [TEST_SUPABASE_URL, "sb_secret_abcdefghijkl"], [TEST_SUPABASE_URL, "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.x"], [TEST_SUPABASE_URL, ""]]) {
      expect(publicConfigFrom(u, k)).toBeNull();
    }
  });

  it("without a client every call answers not_configured and nothing is fetched", async () => {
    const page = fakePage(`${ORIGIN}/auth/callback?code=abc`);
    const api = createAuthApi({ client: null, location: page.location, history: page.history, isOnline: () => true });
    expect(api.isConfigured()).toBe(false);
    expect(await api.getAccessToken()).toBeNull();
    expect(await api.getSessionSummary()).toEqual({ signedIn: false, email: null });
    for (const r of [await api.signInWithPassword("a@b.c", "x"), await api.signUp("a@b.c", "x"), await api.continueWithGoogle(), await api.signOut("global"),
      await api.requestPasswordReset("a@b.c"), await api.completeOAuthCallback()]) {
      expect(r).toEqual({ ok: false, error: "not_configured" });
    }
    expect(page.replaced).toEqual(["/auth/callback"]); // the code is stripped even so
  });

  it("committed constants: routes, the sign-up flag and the password length are explicit (L4 and L5 open)", () => {
    expect(AUTH_CALLBACK_PATH).toBe("/auth/callback");
    expect(AUTH_CONFIRM_PATH).toBe("/auth/confirm");
    expect(typeof SIGN_UP_OPEN).toBe("boolean");
    expect(PASSWORD_MIN_LENGTH).toBeGreaterThanOrEqual(8);
  });

  it("F-01: src/auth imports only its own modules, src/types and the supabase-js package (nothing other pages could change)", () => {
    const dir = join(import.meta.dirname, "../../../src/auth");
    const specifier = /(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)["'`]([^"'`]+)["'`]/gm;
    for (const f of readdirSync(dir).filter((n) => /\.(ts|js|mts|mjs)$/.test(n))) {
      const code = readFileSync(join(dir, f), "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const m of code.matchAll(specifier)) {
        const spec = m[1] ?? "";
        const ok = /^\.\/[A-Za-z0-9_-]+\.ts$/.test(spec) || /^\.\.\/types\/[A-Za-z0-9_-]+\.ts$/.test(spec) || spec === "@supabase/supabase-js";
        expect(ok, `${f} imports ${spec}`).toBe(true);
      }
    }
  });

  it("src/auth holds no role logic, no metadata reads, no HTML sinks and writes no web storage of its own", () => {
    const dir = join(import.meta.dirname, "../../../src/auth");
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts"))) {
      const code = readFileSync(join(dir, f), "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(code, f).not.toMatch(/super_admin|user_metadata|app_metadata|raw_user_meta_data|\/rest\/v1|profiles/);
      expect(code, f).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
      expect(code, f).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/);
      expect(code, f).not.toMatch(/sb_secret_|service_role|process\.env/);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
describe("redirects (AUTH-RED, console rules §9)", () => {
  it("safeNext keeps same-origin paths and refuses everything else", () => {
    expect(safeNext("/console/", ORIGIN)).toBe("/console/");
    expect(safeNext("/console/?p=1", ORIGIN)).toBe("/console/?p=1");
    for (const bad of ["//evil.example", "/\\evil.example", "/%2f%2fevil.example", "/\t/evil.example", "https://evil.example/", "javascript:alert(1)",
      "console", "", null, 42, "/%E0%A4%A", "/" + "a".repeat(600)]) {
      expect(safeNext(bad, ORIGIN)).toBe("/");
    }
  });

  it("redirectTo values are exact URLs on our origin", () => {
    expect(oauthRedirectTo(ORIGIN)).toBe(`${ORIGIN}/auth/callback`);
    expect(oauthRedirectTo(ORIGIN, "/")).toBe(`${ORIGIN}/auth/callback`);
    expect(oauthRedirectTo(ORIGIN, "/console/")).toBe(`${ORIGIN}/auth/callback?next=%2Fconsole%2F`);
    expect(oauthRedirectTo(ORIGIN, "//evil.example/")).toBe(`${ORIGIN}/auth/callback`);
    expect(emailRedirectTo(ORIGIN)).toBe(`${ORIGIN}/auth/confirm`);
    expect(emailRedirectTo(`${ORIGIN}/somewhere/else?x=1`)).toBe(`${ORIGIN}/auth/confirm`);
  });

  it("sign-up and reset ask Supabase to return to exactly /auth/confirm", async () => {
    const { api, server } = setup();
    expect(await api.signUp(` ${USER.email} `, USER.password)).toEqual({ ok: true, signedIn: false });
    expect(await api.requestPasswordReset(USER.email)).toEqual({ ok: true });
    expect(await api.resendSignUpEmail(USER.email)).toEqual({ ok: true });
    expect(server.calls.map((c) => c.path)).toEqual(["/signup", "/recover", "/resend"]);
    for (const c of server.calls) expect(c.query.get("redirect_to")).toBe(`${ORIGIN}/auth/confirm`);
    expect(server.calls[0]?.body?.email).toBe(USER.email);
    expect(server.calls[0]?.body?.code_challenge_method).toBe("s256"); // PKCE on the sign-up request too
    for (const c of server.calls) {
      expect(c.headers.apikey).toBe(TEST_PUBLISHABLE_KEY);
      expect(JSON.stringify(c.headers)).not.toMatch(/sb_secret_|service_role/);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
describe("/auth/callback (Google PKCE return only)", () => {
  it("exchanges the code with the stored verifier, strips the URL first, and returns the safe next", async () => {
    const storage = memoryStorage();
    const start = setup(`${ORIGIN}/console/`, { storage });
    const started = await start.api.continueWithGoogle("/console/");
    expect(started.ok && new URL(started.url).searchParams.get("redirect_to")).toBe(`${ORIGIN}/auth/callback?next=%2Fconsole%2F`);
    const back = setup(`${ORIGIN}/auth/callback?code=good-code&next=%2Fconsole%2F`, { storage });
    const strippedAtExchange: number[] = [];
    back.server.hooks.onCall = () => strippedAtExchange.push(back.page.replaced.length);
    const r = await back.api.completeOAuthCallback();
    expect(r).toEqual({ ok: true, next: "/console/" });
    expect(strippedAtExchange).toEqual([1]); // the URL was clean before the code went to Supabase
    expect(back.page.replaced).toEqual(["/auth/callback"]);
    expect(back.page.location.href).toBe(`${ORIGIN}/auth/callback`);
    const tokenCall = back.server.calls.find((c) => c.path === "/token");
    expect(tokenCall?.query.get("grant_type")).toBe("pkce");
    expect(tokenCall?.body?.auth_code).toBe("good-code");
    expect(typeof tokenCall?.body?.code_verifier).toBe("string");
    expect(await back.api.getAccessToken()).toMatch(/^eyJ/);
    expect(storage.map.has(`${STORAGE_KEY}-code-verifier`)).toBe(false); // single use
  });

  it("a code with no stored verifier (opened in another app or browser) is other_browser, with no exchange", async () => {
    const s = setup(`${ORIGIN}/auth/callback?code=good-code`);
    expect(await s.api.completeOAuthCallback()).toEqual({ ok: false, error: "other_browser" });
    expect(s.server.calls.filter((c) => c.path === "/token")).toHaveLength(0);
    expect(s.page.replaced).toEqual(["/auth/callback"]);
  });

  it("Google errors map to our own kinds and the description is never read", async () => {
    const cases: Array<[string, string]> = [
      ["?error=access_denied&error_description=%3Cscript%3Ex%3C%2Fscript%3E", "provider_cancelled"],
      ["?error=server_error&error_code=signup_disabled&error_description=x", "signup_disabled"],
      ["#error=server_error&error_code=provider_disabled&error_description=x", "provider_failed"],
      ["?error=invalid_request&error_code=flow_state_expired", "expired_or_invalid"],
      ["", "invalid_link"],
      ["?next=%2Fconsole%2F", "invalid_link"],
    ];
    for (const [suffix, kind] of cases) {
      const s = setup(`${ORIGIN}/auth/callback${suffix}`);
      const r = await s.api.completeOAuthCallback();
      expect(r).toEqual({ ok: false, error: kind });
      expect(JSON.stringify(r)).not.toMatch(/script|description/);
      expect(s.page.location.href).toBe(`${ORIGIN}/auth/callback`);
    }
    expect(oauthReturnErrorKind("access_denied", null)).toBe("provider_cancelled");
  });

  it("an unsafe next falls back to /", async () => {
    const storage = memoryStorage();
    await setup(`${ORIGIN}/`, { storage }).api.continueWithGoogle();
    const s = setup(`${ORIGIN}/auth/callback?code=good-code&next=%2F%2Fevil.example`, { storage });
    expect(await s.api.completeOAuthCallback()).toEqual({ ok: true, next: "/" });
  });

  it("an implicit-flow fragment handed to the callback never becomes a session", async () => {
    const s = setup(`${ORIGIN}/auth/callback#access_token=${session().access_token}&refresh_token=r&expires_in=900&token_type=bearer`);
    expect(await s.api.completeOAuthCallback()).toEqual({ ok: false, error: "invalid_link" });
    expect(await s.api.getAccessToken()).toBeNull();
    expect(s.page.location.href).toBe(`${ORIGIN}/auth/callback`);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
describe("/auth/confirm (every email link: verify only, then the D7 sign-outs)", () => {
  it("readConfirmLink strips token_hash and type at once, usable or not", () => {
    for (const [query, expected] of [
      ["?token_hash=goodhash1234&type=email", { type: "email", tokenHash: "goodhash1234" }],
      ["?token_hash=goodhash1234&type=recovery", { type: "recovery", tokenHash: "goodhash1234" }],
      ["?token_hash=goodhash1234&type=magiclink", null],
      ["?token_hash=goodhash1234&type=signup", null],
      ["?type=email", null],
      ["?token_hash=%3Cx%3E&type=email", null],
      ["", null],
    ] as const) {
      const s = setup(`${ORIGIN}/auth/confirm${query}`);
      expect(s.api.readConfirmLink()).toEqual(expected);
      expect(s.page.replaced).toEqual(["/auth/confirm"]);
      expect(s.server.calls).toHaveLength(0); // nothing is verified on load
    }
  });

  it("type=email: verifyOtp with the token hash, then signOut local, leaving no session", async () => {
    const s = setup(`${ORIGIN}/auth/confirm?token_hash=goodhash1234&type=email`);
    const link = s.api.readConfirmLink();
    expect(link).not.toBeNull();
    if (!link) return;
    expect(await s.api.confirmSignUpLink(link)).toEqual({ ok: true });
    expect(s.server.paths()).toEqual(["POST /verify", "POST /logout?scope=local"]);
    expect(s.server.calls[0]?.body).toMatchObject({ token_hash: "goodhash1234", type: "email" });
    expect(await s.api.getAccessToken()).toBeNull();
    expect(await s.api.verifyRecoveryLink(link)).toEqual({ ok: false, error: "invalid_link" });
  });

  it("type=email with a used or expired hash: expired_or_invalid, nothing signed in", async () => {
    const s = setup();
    expect(await s.api.confirmSignUpLink({ type: "email", tokenHash: "usedhash1234" })).toEqual({ ok: false, error: "expired_or_invalid" });
    expect(await s.api.getAccessToken()).toBeNull();
  });

  it("type=recovery: verify, keep the session for the form, then the new password ends every session (global)", async () => {
    const s = setup(`${ORIGIN}/auth/confirm?token_hash=goodhash1234&type=recovery`);
    const link = s.api.readConfirmLink();
    if (!link) throw new Error("link expected");
    expect(await s.api.verifyRecoveryLink(link)).toEqual({ ok: true });
    expect(await s.api.getAccessToken()).toMatch(/^eyJ/);
    expect(await s.api.setNewPassword("a new long example passphrase", "link")).toEqual({ ok: true, otherSessionsEnded: true, signedOut: true });
    expect(s.server.paths()).toEqual(["POST /verify", "PUT /user", "POST /logout?scope=global"]);
    expect(s.server.calls[1]?.body?.password).toBe("a new long example passphrase");
    expect(await s.api.getAccessToken()).toBeNull();
  });

  it("type=recovery, global sign-out unreachable: this browser is still signed out, and the result says others may not be", async () => {
    const s = setup();
    expect(await s.api.verifyRecoveryLink({ type: "recovery", tokenHash: "goodhash1234" })).toEqual({ ok: true });
    s.server.fail["POST /logout?scope=global"] = "network";
    expect(await s.api.setNewPassword("a new long example passphrase", "link")).toEqual({ ok: true, otherSessionsEnded: false, signedOut: true });
    expect(await s.api.getAccessToken()).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
describe("in-app flows, sign-out scopes and session", () => {
  it("reset by emailed code: verifyOtp recovery, new password, then signOut others; this device stays signed in", async () => {
    const s = setup();
    expect(await s.api.verifyEmailCode(USER.email, " 123 456 ", "recovery")).toEqual({ ok: true });
    expect(s.server.calls[0]?.body).toMatchObject({ email: USER.email, token: "123456", type: "recovery" });
    expect(await s.api.setNewPassword("a new long example passphrase", "code")).toEqual({ ok: true, otherSessionsEnded: true, signedOut: false });
    expect(s.server.paths()).toEqual(["POST /verify", "PUT /user", "POST /logout?scope=others"]);
    expect(await s.api.getAccessToken()).toMatch(/^eyJ/);
  });

  it("auth-js 2.120.0 emits PASSWORD_RECOVERY after verifyOtp type recovery (client side; the server half is still to verify live)", async () => {
    const s = setup();
    const events: string[] = [];
    s.api.onAuthChange((e) => events.push(e.event));
    await s.api.verifyRecoveryLink({ type: "recovery", tokenHash: "goodhash1234" });
    await new Promise((r) => setTimeout(r, 0));
    expect(events).toContain("password_recovery");
  });

  it("sign-up by emailed code uses type email; a wrong code is expired_or_invalid", async () => {
    const s = setup();
    expect(await s.api.verifyEmailCode(USER.email, "123456", "signup")).toEqual({ ok: true });
    expect(s.server.calls[0]?.body).toMatchObject({ type: "email" });
    expect(await s.api.verifyEmailCode(USER.email, "000000", "signup")).toEqual({ ok: false, error: "expired_or_invalid" });
    expect(await s.api.verifyEmailCode(USER.email, "   ", "signup")).toEqual({ ok: false, error: "expired_or_invalid" });
  });

  it("sign-up closed in the app: signup_disabled with no request", async () => {
    const s = setup(`${ORIGIN}/`, { signUpOpen: false });
    expect(await s.api.signUp(USER.email, USER.password)).toEqual({ ok: false, error: "signup_disabled" });
    expect(s.server.calls).toHaveLength(0);
  });

  it("Sign out is local and never depends on the network", async () => {
    const s = await signedIn();
    s.server.fail["POST /logout?scope=local"] = "network";
    expect(await s.api.signOut("local")).toEqual({ ok: true });
    expect(s.server.paths()).toEqual(["POST /logout?scope=local"]);
    expect(await s.api.getAccessToken()).toBeNull();
  });

  it("Sign out everywhere is global; if it fails the person stays signed in and sees the error", async () => {
    const s = await signedIn();
    s.server.fail["POST /logout?scope=global"] = "network";
    expect(await s.api.signOut("global")).toEqual({ ok: false, error: "unavailable" });
    expect(await s.api.getAccessToken()).toMatch(/^eyJ/);
    s.online.value = false;
    expect(await s.api.signOut("global")).toEqual({ ok: false, error: "offline" });
    delete s.server.fail["POST /logout?scope=global"];
    expect(await s.api.signOut("global")).toEqual({ ok: true });
    expect(await s.api.getAccessToken()).toBeNull();
  });

  it("sign-in errors map to Wren's kinds", async () => {
    const s = setup();
    expect(await s.api.signInWithPassword(USER.email, "wrong")).toEqual({ ok: false, error: "invalid_credentials" });
    s.server.fail["POST /token"] = 429;
    expect(await s.api.signInWithPassword(USER.email, USER.password)).toEqual({ ok: false, error: "rate_limited" });
    for (const status of [500, 502, 503]) {
      s.server.fail["POST /token"] = status;
      expect(await s.api.signInWithPassword(USER.email, USER.password)).toEqual({ ok: false, error: "unavailable" });
    }
    s.server.fail["POST /token"] = "network";
    expect(await s.api.signInWithPassword(USER.email, USER.password)).toEqual({ ok: false, error: "unavailable" });
    s.online.value = false;
    expect(await s.api.signInWithPassword(USER.email, USER.password)).toEqual({ ok: false, error: "offline" });
  });

  it("getAccessToken, the session summary and auth events (no role anywhere)", async () => {
    const s = setup();
    const events: string[] = [];
    const stop = s.api.onAuthChange((e) => {
      events.push(`${e.event}:${e.signedIn}`);
      expect(Object.keys(e).sort()).toEqual(["email", "event", "signedIn"]);
    });
    expect(await s.api.getAccessToken()).toBeNull();
    await s.api.signInWithPassword(USER.email, USER.password);
    expect(await s.api.getSessionSummary()).toEqual({ signedIn: true, email: USER.email });
    await s.api.signOut("local");
    await new Promise((r) => setTimeout(r, 0));
    stop();
    await s.api.signInWithPassword(USER.email, USER.password);
    await new Promise((r) => setTimeout(r, 0));
    expect(events).toEqual(["initial:false", "signed_in:true", "signed_out:false"]);
  });

  it("toAuthErrorKind covers Wren's error map", () => {
    const table: Array<[unknown, boolean, string]> = [
      [{ code: "invalid_credentials", status: 400 }, true, "invalid_credentials"],
      [{ code: "email_not_confirmed", status: 400 }, true, "email_not_confirmed"],
      [{ code: "weak_password", status: 422 }, true, "weak_password"],
      [{ name: "AuthWeakPasswordError" }, true, "weak_password"],
      [{ code: "same_password", status: 422 }, true, "same_password"],
      [{ code: "over_email_send_rate_limit", status: 429 }, true, "rate_limited"],
      [{ status: 429 }, true, "rate_limited"],
      [{ code: "otp_expired", status: 403 }, true, "expired_or_invalid"],
      [{ code: "signup_disabled", status: 422 }, true, "signup_disabled"],
      [{ code: "refresh_token_already_used", status: 400 }, true, "session_missing"],
      [{ name: "AuthSessionMissingError", status: 400 }, true, "session_missing"],
      [{ name: "AuthPKCECodeVerifierMissingError", code: "pkce_code_verifier_not_found" }, true, "other_browser"],
      [{ code: "request_timeout", status: 504 }, true, "unavailable"],
      [{ name: "AuthRetryableFetchError", status: 0 }, false, "offline"],
      [new TypeError("fetch failed"), true, "unavailable"],
      [{ code: "validation_failed", status: 400 }, true, "unknown"],
      [null, true, "unknown"],
    ];
    for (const [error, online, kind] of table) expect(toAuthErrorKind(error, online)).toBe(kind);
  });
});
