// requireSuperAdmin: the one guard every /api/* Function calls first (all but agent-run).
// Order (docs/security/console-rules.md §2, doc 04 §5.2, auth.md §2–§3):
//   env guard → request guard (method, x-job-mac, URL credentials, Sec-Fetch-Site/Origin, bearer)
//   → approve only: #1 job MAC, #2 production, #3 kill switch (before the token is read; review D6)
//   → verifyAccessToken (Juno: token, role read, and at approve #4–#7) → role === super_admin.
// The first failing step answers with `{"error": code}` and `Cache-Control: no-store`; nothing after it runs.
// Owner: agent-console-engineer (Otto). Reviewer: security-expert (Ward).
import { createHash } from "node:crypto";
import type { ApproveGuardOptions, GuardLevel, RequireSuperAdmin, VerifiedCaller } from "../../../src/types/auth.ts";
import { forbiddenSupabaseEnv, publicPairProblem } from "./supabase-auth.ts";
import { deps, type Env } from "./deps.ts";
import { apiError, log, methodNotAllowed } from "./http.ts";

// ─── Env guard ──────────────────────────────────────────────────────────────

/**
 * Names of the problems in the environment (for the log only), or [] when it is fine.
 * The Supabase rule is Juno's one implementation (console rules §6.1); D-006 adds ANTHROPIC_BASE_URL.
 */
export function envProblems(env: Env): string[] {
  const problems = [...forbiddenSupabaseEnv({ ...env })];
  const pair = publicPairProblem(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY);
  if (pair) problems.push(`public_pair:${pair}`);
  // D-006: a set ANTHROPIC_BASE_URL (even empty) would route Claude through a gateway billed in Netlify credits.
  if (env.ANTHROPIC_BASE_URL !== undefined) problems.push("ANTHROPIC_BASE_URL");
  return problems;
}

/** 500 misconfigured when the environment breaks a rule; the log names variables, never values (AUTH-ENV-07). */
export function envGuard(route: string): Response | null {
  const problems = envProblems(deps().env());
  if (problems.length === 0) return null;
  log({ route, status: 500, code: "misconfigured", problems });
  return apiError("misconfigured");
}

// ─── Request guard ──────────────────────────────────────────────────────────

const SAFE = new Set(["GET", "HEAD"]);
const BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;
const TOKEN_PARAMS = ["access_token", "refresh_token", "token", "jwt", "apikey", "code", "token_hash"];

type RequestGuardResult = { ok: true; token: string | null } | { ok: false; response: Response };

/** Local checks only, no network call (console rules §2; Ward's examples/02-request-guard-csrf-origin). */
export function requestGuard(req: Request, methods: readonly string[], approve: boolean): RequestGuardResult {
  // 1. No CORS: OPTIONS and unserved methods get 405 with no Access-Control-Allow-* header.
  if (req.method === "OPTIONS" || !methods.includes(req.method)) return { ok: false, response: methodNotAllowed(methods) };
  // 2. A job MAC is authority only inside agent-run; on a browser route it's a bug or an attack (review D3).
  if (req.headers.has("x-job-mac")) return { ok: false, response: apiError("job_mac_not_accepted") };
  // 3. Credentials never travel in the URL.
  const url = new URL(req.url);
  if (TOKEN_PARAMS.some((p) => url.searchParams.has(p))) return { ok: false, response: apiError("credentials_in_url") };
  // 4. CSRF defence in depth on unsafe methods: Sec-Fetch-Site wins when present, else Origin must be ours.
  if (!SAFE.has(req.method)) {
    const site = req.headers.get("sec-fetch-site");
    const sameOrigin = site ? site === "same-origin" : req.headers.get("origin") === url.origin;
    if (!sameOrigin) return { ok: false, response: apiError("cross_site") };
  }
  // 5. Exactly one bearer JWT, only from the Authorization header. Approve hands a missing token on (D6).
  const m = BEARER.exec(req.headers.get("authorization") ?? "");
  if (!m) return approve ? { ok: true, token: null } : { ok: false, response: apiError("no_token", { "www-authenticate": "Bearer" }) };
  return { ok: true, token: m[1]! };
}

// ─── Negative role cache (console rules §2) ─────────────────────────────────

/** A warm instance may remember "this token is not super_admin" for ≤ 60 s. It never caches an allow. */
const DENY_CACHE_MS = 60_000;
const denyCache = new Map<string, number>();   // sha256(token) → expiry (ms)

const tokenKey = (token: string) => createHash("sha256").update(token).digest("hex");

function cachedDeny(token: string, now: number): boolean {
  const k = tokenKey(token);
  const until = denyCache.get(k);
  if (until === undefined) return false;
  if (until > now) return true;
  denyCache.delete(k);
  return false;
}

function rememberDeny(token: string, now: number): void {
  if (denyCache.size > 1000) denyCache.clear();   // bounded memory on a warm instance
  denyCache.set(tokenKey(token), now + DENY_CACHE_MS);
}

/** Tests only. */
export function clearDenyCacheForTests(): void {
  denyCache.clear();
}

// ─── requireSuperAdmin ──────────────────────────────────────────────────────

/** The methods every console route may be called with; a route narrows them with createGuard. */
export const ALL_METHODS = ["GET", "HEAD", "POST"] as const;

/**
 * Builds a guard for a route that serves `methods`, so an unserved method is the request guard's first refusal
 * (405 before any token work). `requireSuperAdmin` below serves GET, HEAD and POST.
 */
export function createGuard(methods: readonly string[], route = "api"): RequireSuperAdmin {
  async function guard(req: Request, level: "standard"): Promise<VerifiedCaller | Response>;
  async function guard(req: Request, level: "approve", opts: ApproveGuardOptions): Promise<VerifiedCaller | Response>;
  async function guard(req: Request, level: GuardLevel, opts?: ApproveGuardOptions): Promise<VerifiedCaller | Response> {
    const d = deps();
    const env = d.env();

    // Env guard first: a misconfigured environment answers 500 before anything else.
    const envFail = envGuard(route);
    if (envFail) return envFail;

    const approve = level === "approve";
    const rg = requestGuard(req, methods, approve);
    if (!rg.ok) {
      log({ route, status: rg.response.status, stage: "request" });
      return rg.response;
    }

    if (approve) {
      // #1 is step 2 of the request guard (x-job-mac). #2 and #3 are local: zero network calls on refusal.
      if (opts?.deployContext !== "production") return refuse(route, "not_production");
      if (env.CONSOLE_COMMITS_ENABLED !== "true") return refuse(route, "commits_disabled");
    }
    const token = rg.token;
    if (token === null) return apiError("no_token", { "www-authenticate": "Bearer" });

    const now = d.now();
    if (!approve && cachedDeny(token, now)) return refuse(route, "not_super_admin");

    let result;
    try {
      result = await d.verifyAccessToken(token, level);
    } catch (err) {
      // Fail closed: a verifier that throws means we can't tell, so Supabase counts as unavailable.
      log({ route, status: 503, code: "auth_unavailable", reason: "verifier_threw", error: String(err).slice(0, 200) });
      return apiError("auth_unavailable");
    }
    if (!result.ok) {
      if (result.code === "not_super_admin") rememberDeny(token, now);
      return refuse(route, result.code);
    }
    // Belt and braces: the verifier read the role; only super_admin passes.
    if (result.caller.role !== "super_admin") {
      rememberDeny(token, now);
      return refuse(route, "not_super_admin");
    }
    return result.caller;
  }
  return guard;
}

function refuse(route: string, code: Parameters<typeof apiError>[0]): Response {
  const res = apiError(code, code === "no_token" ? { "www-authenticate": "Bearer" } : {});
  log({ route, status: res.status, code });
  return res;
}

/** The contract's guard (auth.md §2): `requireSuperAdmin(req, "standard")` or `(req, "approve", { deployContext })`. */
export const requireSuperAdmin: RequireSuperAdmin = createGuard(ALL_METHODS);
