// Shared fixture: Supabase Auth and our /api/agents mocked at the network layer, a pinned clock, and a hard
// failure if the page reaches any other off-origin host. No live call is possible, so no real secret is needed.
import { test as base, expect, type BrowserContext } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

export const REF = "abcdefghijklmnop";
export const SUPA = `https://${REF}.supabase.co`;
export const PUBLISHABLE = "sb_publishable_EXAMPLEEXAMPLEEXAMPLE"; // clearly fake
export const STORAGE_KEY = `sb-${REF}-auth-token`;               // key supabase-js 2.120.0 uses for the session
export const NOW = new Date("2026-12-11T09:00:00-05:00");

export const ANA = { id: "22222222-2222-4222-8222-222222222222", email: "ana@example.test", password: "correct horse battery staple" };
export const LEAD = { id: "11111111-1111-4111-8111-111111111111", email: "lead@example.test", password: "another long example password" };
export type User = typeof ANA;

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const nowSec = Math.floor(NOW.getTime() / 1000);
/** A token-shaped string with a fake signature. The browser never verifies it; only the (mocked) server would. */
export const fakeJwt = (sub: string) =>
  `${b64({ alg: "ES256", typ: "JWT", kid: "example" })}.${b64({ iss: `${SUPA}/auth/v1`, aud: "authenticated", role: "authenticated", sub, exp: nowSec + 900 })}.EXAMPLE-NOT-A-SIGNATURE`;
export const sessionFor = (u: User) => ({
  access_token: fakeJwt(u.id), token_type: "bearer", expires_in: 900, expires_at: nowSec + 900, refresh_token: `refresh-${u.id.slice(0, 4)}`,
  user: { id: u.id, aud: "authenticated", role: "authenticated", email: u.email, email_confirmed_at: "2026-12-01T00:00:00Z",
    app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {}, identities: [], created_at: "2026-12-01T00:00:00Z" },
});

export interface Call { method: string; path: string; search: string; headers: Record<string, string>; body: string | null }
export interface Behaviour {
  users: User[];
  recover: "ok" | "emailLimit" | "ipLimit" | "down";
  signup: "new" | "existing" | "down";
  /** status of GET/POST /api/agents (our own Function, mocked) */
  agents: 200 | 401 | 403 | "down";
  /** answer of PUT /auth/v1/user (set a new password) */
  updatePassword: "ok" | "weak" | "same";
  supabaseDown: boolean;
}
export const defaults = (): Behaviour => ({ users: [ANA, LEAD], recover: "ok", signup: "new", agents: 200, updatePassword: "ok", supabaseDown: false });

/** What the emails would carry (fake). A code only works for an address that was sent one; a token_hash works once. */
export const CODE = "123456";
export const HASH = { email: "hash-email-EXAMPLE", recovery: "hash-recovery-EXAMPLE" } as const;

// Error bodies use the fields @supabase/auth-js 2.120.0 parses ({code, error_code, msg}). They are NOT recorded
// from a live project: record one real response of each kind by hand before trusting the exact shape.
const err = (status: number, error_code: string, msg: string) => ({ status, body: { code: status, error_code, msg } });

async function installSupabase(context: BrowserContext, b: Behaviour, calls: Call[]) {
  const sentCode = new Set<string>();   // addresses an email with a code was "sent" to (reset: known accounts only; sign-up: new addresses only)
  const usedHash = new Set<string>();
  await context.route(`${SUPA}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": req.headers()["access-control-request-headers"] ?? "*", "access-control-allow-methods": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    calls.push({ method: req.method(), path: url.pathname, search: url.search, headers: req.headers(), body: req.postData() });
    if (b.supabaseDown) return route.abort("connectionrefused");
    const reply = (status: number, body: unknown) => route.fulfill({ status, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = () => { try { return JSON.parse(req.postData() ?? "{}"); } catch { return {}; } };
    const grant = url.searchParams.get("grant_type");

    if (url.pathname === "/auth/v1/token" && grant === "password") {
      const { email, password } = json();
      const u = b.users.find((x) => x.email === email && x.password === password);
      if (u) return reply(200, sessionFor(u));
      const e = err(400, "invalid_credentials", "Invalid login credentials"); // same answer for a wrong password and an unknown email
      return reply(e.status, e.body);
    }
    if (url.pathname === "/auth/v1/token" && grant === "pkce") {
      if (json().auth_code === "valid-code") return reply(200, sessionFor(ANA));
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
      return reply(200, sessionFor(b.users.find((x) => x.email === v.email) ?? ANA));
    }
    if (url.pathname === "/auth/v1/user" && req.method() === "PUT") {
      if (!/^Bearer \S+/.test(req.headers().authorization ?? "")) { const e = err(401, "no_authorization", "This endpoint requires a Bearer token"); return reply(e.status, e.body); }
      if (b.updatePassword === "weak") return reply(422, { code: 422, error_code: "weak_password", msg: "Password is too weak", weak_password: { reasons: ["length"] } });
      if (b.updatePassword === "same") { const e = err(422, "same_password", "New password should be different from the old password."); return reply(e.status, e.body); }
      return reply(200, sessionFor(ANA).user);
    }
    if (url.pathname === "/auth/v1/resend") return reply(200, {});
    if (url.pathname === "/auth/v1/recover") {
      if (b.recover === "down") return reply(503, { msg: "upstream unavailable" });
      if (b.users.some((x) => x.email === json().email)) sentCode.add(json().email);
      if (b.recover === "ipLimit") { const e = err(429, "over_request_rate_limit", "Request rate limit reached"); return reply(e.status, e.body); }
      if (b.recover === "emailLimit") { const e = err(429, "over_email_send_rate_limit", "Email rate limit exceeded"); return reply(e.status, e.body); }
      return reply(200, {});
    }
    if (url.pathname === "/auth/v1/signup") {
      if (b.signup === "down") return reply(503, { msg: "upstream unavailable" });
      if (b.signup === "new") sentCode.add(json().email);
      // Shape for an existing address is NOT documented on the pages read: to verify against a real project.
      return reply(200, { ...sessionFor(ANA).user, identities: b.signup === "existing" ? [] : [{ identity_id: "x", provider: "email" }], email_confirmed_at: undefined });
    }
    if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === "/auth/v1/authorize") {
      return route.fulfill({ status: 302, headers: { location: `${url.searchParams.get("redirect_to")}?code=valid-code` } });
    }
    return reply(404, { msg: `unmocked ${req.method()} ${url.pathname}` }); // surfaces in the test as a failed expectation
  });
}

export interface Fixtures { blocked: string[]; supabase: { behave: Behaviour; calls: Call[]; signedIn(u: User): Promise<void> }; agentCalls: Call[] }
export const test = base.extend<Fixtures>({
  blocked: async ({ context, baseURL }, use) => {
    const blocked: string[] = [];
    // Registered first = matched last: any off-origin request nobody mocked is aborted and recorded.
    await context.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith(baseURL!)) return route.continue();
      blocked.push(url);
      return route.abort("blockedbyclient");
    });
    await use(blocked);
  },
  supabase: async ({ context, blocked }, use) => {
    void blocked;
    const behave = defaults();
    const calls: Call[] = [];
    await installSupabase(context, behave, calls);
    await use({ behave, calls, signedIn: async (u) => { await context.addInitScript(([k, v]) => localStorage.setItem(k, v), [STORAGE_KEY, JSON.stringify(sessionFor(u))] as const); } });
  },
  agentCalls: async ({ context, supabase }, use) => {
    const calls: Call[] = [];
    await context.route("**/api/agents", (route) => {
      const r = route.request();
      calls.push({ method: r.method(), path: "/api/agents", search: "", headers: r.headers(), body: null });
      const s = supabase.behave.agents;
      if (s === "down") return route.abort("connectionrefused");
      return route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(s === 200 ? { agents: ["Isobel", "Otto"] } : { error: "x" }) });
    });
    await use(calls);
  },
  page: async ({ page, supabase }, use) => {
    void supabase;
    await page.clock.setFixedTime(NOW);
    await use(page);
  },
});
export { expect };

/** Zero violations for WCAG 2.0 A/AA, 2.1 AA and 2.2 AA (the repo's gate is zero serious or critical; we ask for none). */
export async function expectNoAxeViolations(page: import("@playwright/test").Page, label: string) {
  const r = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]["page"] }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s)`), `axe on "${label}"`).toEqual([]);
}
