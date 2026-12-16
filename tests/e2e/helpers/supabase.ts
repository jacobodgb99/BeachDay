// Supabase mocked at the network layer (ported from knowledge/qa-engineer/examples/04-e2e-auth-mocked-supabase, doc 05 section 1.5).
// Every request to https://*.supabase.co/** is answered here (a wildcard: a Deploy Preview build holds the real project ref).
// Answers: Auth (token password, refresh_token and pkce, signup, recover, verify, user, logout, authorize, resend), the Data API read of
// public.profiles (the role the Account sheet may use as a hint), and a JWKS document whose key really signs the seeded tokens.
// Error bodies use the fields auth-js 2.120.0 reads ({code, error_code, msg}); they are NOT recorded from a live project
// (to verify by hand, doc 05 section 1.7 check 5).
import type { BrowserContext } from "@playwright/test";
import { PUBLISHABLE_KEY, STORAGE_KEY, SUPABASE_REF, SUPABASE_URL } from "./env.ts";
import { accessToken, jwks } from "./tokens.ts";

export { PUBLISHABLE_KEY, STORAGE_KEY, SUPABASE_REF, SUPABASE_URL };

export interface User { id: string; email: string; password: string; role: "user" | "super_admin" }
export const ANA: User = { id: "22222222-2222-4222-8222-222222222222", email: "ana@example.test", password: "correct horse battery staple", role: "user" };
export const LEAD: User = { id: "11111111-1111-4111-8111-111111111111", email: "lead@example.test", password: "another long example password", role: "super_admin" };

/** What the emails would carry (fake). A code only works for an address that was sent one; a token_hash works once. */
export const CODE = "123456";
export const HASH = { email: "hash-email-EXAMPLE", recovery: "hash-recovery-EXAMPLE" } as const;

export interface Call { method: string; path: string; search: string; headers: Record<string, string>; body: string | null }
export interface Behaviour {
  users: User[];
  recover: "ok" | "emailLimit" | "ipLimit" | "down";
  signup: "new" | "existing" | "down";
  updatePassword: "ok" | "weak" | "same";
  /** grant_type=refresh_token: a definite refusal ends the session (AC-A9), "network" fails the request only. */
  refresh: "ok" | "refresh_token_not_found" | "network";
  /** Data API read of public.profiles: the role comes from here, never from a claim. */
  profiles: "ok" | "down";
  supabaseDown: boolean;
}
export const defaults = (): Behaviour => ({ users: [ANA, LEAD], recover: "ok", signup: "new", updatePassword: "ok", refresh: "ok", profiles: "ok", supabaseDown: false });

export interface SessionOptions { nowSec: number; lifetimeS?: number; amrAgeS?: number }

export const sessionFor = (u: User, o: SessionOptions) => {
  const access_token = accessToken({
    supabaseUrl: SUPABASE_URL, userId: u.id, email: u.email, nowSec: o.nowSec, ...(o.lifetimeS !== undefined && { lifetimeS: o.lifetimeS }),
    amr: [{ method: "password", timestamp: o.nowSec - (o.amrAgeS ?? 0) }],
  });
  return {
    access_token, token_type: "bearer", expires_in: o.lifetimeS ?? 900, expires_at: o.nowSec + (o.lifetimeS ?? 900), refresh_token: `refresh-${u.id.slice(0, 4)}`,
    user: {
      id: u.id, aud: "authenticated", role: "authenticated", email: u.email, email_confirmed_at: "2026-12-01T00:00:00Z",
      app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {}, identities: [], created_at: "2026-12-01T00:00:00Z",
    },
  };
};

const err = (status: number, error_code: string, msg: string) => ({ status, body: { code: status, error_code, msg } });

export interface SupabaseMock {
  readonly behave: Behaviour;
  readonly calls: Call[];
  /** Seed a session into localStorage before any page script runs (never saved from a real sign-in, doc 05 section 1.5). */
  signedIn(u: User, o?: { amrAgeS?: number; lifetimeS?: number }): Promise<void>;
}

export async function installSupabase(context: BrowserContext, now: () => Date): Promise<SupabaseMock> {
  const behave = defaults();
  const calls: Call[] = [];
  const nowSec = () => Math.floor(now().getTime() / 1000);
  const sentCode = new Set<string>(); // addresses an email with a code was "sent" to
  const usedHash = new Set<string>();
  let seeds = 0;

  await context.route("https://*.supabase.co/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": req.headers()["access-control-request-headers"] ?? "*",
      "access-control-allow-methods": "*",
    };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    calls.push({ method: req.method(), path: url.pathname, search: url.search, headers: req.headers(), body: req.postData() });
    if (behave.supabaseDown) return route.abort("connectionrefused");
    const reply = (status: number, body: unknown) => route.fulfill({ status, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = (): Record<string, any> => { try { return JSON.parse(req.postData() ?? "{}"); } catch { return {}; } }; // eslint-disable-line @typescript-eslint/no-explicit-any
    const grant = url.searchParams.get("grant_type");
    const session = (u: User) => sessionFor(u, { nowSec: nowSec() });

    if (url.pathname === "/auth/v1/.well-known/jwks.json") return reply(200, jwks());

    if (url.pathname === "/auth/v1/token" && grant === "password") {
      const { email, password } = json();
      const u = behave.users.find((x) => x.email === email && x.password === password);
      if (u) return reply(200, session(u));
      const e = err(400, "invalid_credentials", "Invalid login credentials"); // same answer for a wrong password and an unknown email
      return reply(e.status, e.body);
    }
    if (url.pathname === "/auth/v1/token" && grant === "refresh_token") {
      if (behave.refresh === "network") return route.abort("connectionreset");
      if (behave.refresh === "refresh_token_not_found") { const e = err(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found"); return reply(e.status, e.body); }
      const u = behave.users.find((x) => `refresh-${x.id.slice(0, 4)}` === json().refresh_token);
      return u ? reply(200, session(u)) : reply(400, err(400, "refresh_token_not_found", "Invalid Refresh Token").body);
    }
    if (url.pathname === "/auth/v1/token" && grant === "pkce") {
      if (json().auth_code === "valid-code") return reply(200, session(ANA));
      const e = err(400, "flow_state_expired", "invalid flow state, flow state has expired");
      return reply(e.status, e.body);
    }
    if (url.pathname === "/auth/v1/verify") {
      // verifyOtp: { email, token, type } (the typed code) or { token_hash, type } (the email link). No PKCE verifier is involved.
      const v = json();
      const goodCode = v.token === CODE && typeof v.email === "string" && sentCode.has(v.email) && (v.type === "email" || v.type === "recovery");
      const goodHash = typeof v.token_hash === "string" && v.token_hash === HASH[v.type as keyof typeof HASH] && !usedHash.has(v.token_hash);
      if (!goodCode && !goodHash) { const e = err(403, "otp_expired", "Token has expired or is invalid"); return reply(e.status, e.body); }
      if (goodHash) usedHash.add(v.token_hash);
      return reply(200, session(behave.users.find((x) => x.email === v.email) ?? ANA));
    }
    if (url.pathname === "/auth/v1/user") {
      if (!/^Bearer \S+/.test(req.headers().authorization ?? "")) { const e = err(401, "no_authorization", "This endpoint requires a Bearer token"); return reply(e.status, e.body); }
      if (req.method() === "GET") return reply(200, session(ANA).user);
      if (behave.updatePassword === "weak") return reply(422, { code: 422, error_code: "weak_password", msg: "Password is too weak", weak_password: { reasons: ["length"] } });
      if (behave.updatePassword === "same") { const e = err(422, "same_password", "New password should be different from the old password."); return reply(e.status, e.body); }
      return reply(200, session(ANA).user);
    }
    if (url.pathname === "/auth/v1/resend") return reply(200, {});
    if (url.pathname === "/auth/v1/recover") {
      if (behave.recover === "down") return reply(503, { msg: "upstream unavailable" });
      if (behave.users.some((x) => x.email === json().email)) sentCode.add(json().email);
      if (behave.recover === "ipLimit") { const e = err(429, "over_request_rate_limit", "Request rate limit reached"); return reply(e.status, e.body); }
      if (behave.recover === "emailLimit") { const e = err(429, "over_email_send_rate_limit", "Email rate limit exceeded"); return reply(e.status, e.body); }
      return reply(200, {});
    }
    if (url.pathname === "/auth/v1/signup") {
      if (behave.signup === "down") return reply(503, { msg: "upstream unavailable" });
      if (behave.signup === "new") sentCode.add(json().email);
      // The shape for an existing address is not documented on the pages read: to verify against a real project.
      return reply(200, { ...session(ANA).user, identities: behave.signup === "existing" ? [] : [{ identity_id: "x", provider: "email" }], email_confirmed_at: undefined });
    }
    if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === "/auth/v1/authorize") {
      // Google would 302 back. A fulfilled 302 is followed by the browser without going through our Netlify emulation again (the rewrite
      // of /auth/callback would be missed), so the mock answers with a page that navigates, which is a fresh, routed navigation.
      const back = `${url.searchParams.get("redirect_to")}?code=valid-code`;
      return route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><meta charset="utf-8"><title>Google</title><script>location.replace(${JSON.stringify(back)})</script>` });
    }
    if (url.pathname === "/rest/v1/profiles") {
      // The Data API under RLS: the caller sees only their own row. The id comes from the filter the client sent, checked against the bearer's sub.
      if (behave.profiles === "down") return reply(503, { message: "upstream unavailable" });
      const id = new URLSearchParams(url.search).get("id")?.replace(/^eq\./, "");
      const u = behave.users.find((x) => x.id === id);
      return reply(200, u ? [{ role: u.role }] : []);
    }
    return reply(404, { msg: `unmocked ${req.method()} ${url.pathname}` }); // surfaces as a failed expectation
  });

  return {
    behave,
    calls,
    async signedIn(u, o = {}) {
      const s = sessionFor(u, { nowSec: nowSec(), ...o });
      // Seed once per tab and per call: the init script runs again on every navigation, and a sign-out (or a refused session) must
      // not be undone by the next page load. window.name survives same-tab navigations and is not web storage (SEC-15 stays checkable).
      const marker = `e2e-seeded-${++seeds}`;
      await context.addInitScript(([k, v, m]) => {
        if (window.name.includes(m)) return;
        window.name += m;
        localStorage.setItem(k, v);
      }, [STORAGE_KEY, JSON.stringify(s), marker] as const);
    },
  };
}
