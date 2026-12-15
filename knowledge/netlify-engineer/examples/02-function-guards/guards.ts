// Guards every Beach Day console Function runs before doing work.
// Sources: Functions API https://docs.netlify.com/build/functions/api/ ,
// rate limiting https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/ ,
// AI Gateway https://docs.netlify.com/build/ai-gateway/overview/ ,
// Supabase API keys https://supabase.com/docs/guides/api/api-keys (D-007, Accepted 2026-12-14).
import type { Context } from "@netlify/functions";

export class GuardError extends Error {
  status: number;
  /** For the Function log only (names and reason codes, never values). Never sent to the client. */
  detail: unknown;
  constructor(status: number, message: string, detail?: unknown) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

type Env = Record<string, string | undefined>;

/** Fail closed unless the gateway is off and our own key is present (D-004 credit trap). */
export function assertDirectAnthropic(env: Env): void {
  if (env.ANTHROPIC_BASE_URL) {
    // Set => calls go through Netlify AI Gateway and are billed in credits (180 per USD).
    throw new GuardError(500, "ANTHROPIC_BASE_URL is set; refusing to bill Claude usage to Netlify credits");
  }
  if (!env.ANTHROPIC_API_KEY) throw new GuardError(500, "ANTHROPIC_API_KEY missing");
}

/** D-003: only the production deploy may commit to main. */
export function assertProduction(context: Pick<Context, "deploy">): void {
  if (context.deploy?.context !== "production") {
    throw new GuardError(403, `approve is disabled in deploy context "${context.deploy?.context}"`);
  }
}

// ---- Supabase (D-007, Accepted 2026-12-14): the secret key must never exist; the public pair must look right ----

/**
 * Variable NAMES that may never be set: they would hold a key that bypasses RLS.
 * Canonical rule from the security review (docs/security/reviews/2026-12-11-supabase-auth-design.md F-03,
 * docs/security/console-rules.md §6). Matches SUPABASE_SERVICE_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_SECRET_KEY,
 * SUPABASE_JWT_SECRET, any *_SERVICE_ROLE / *_SERVICE_KEY name. Fails even when the value is empty.
 */
const FORBIDDEN_NAME = /(^|_)SERVICE_(ROLE|KEY)|^(VITE_|NEXT_PUBLIC_)?SUPABASE_.*(SECRET|JWT|SERVICE)/i;

/** A legacy `service_role` key is a JWT whose payload says role=service_role. */
function isLegacyServiceRoleJwt(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 3 || !(parts[0] ?? "").startsWith("eyJ")) return false;
  try {
    const payload: unknown = JSON.parse(Buffer.from(parts[1] ?? "", "base64url").toString("utf8"));
    return typeof payload === "object" && payload !== null && (payload as { role?: unknown }).role === "service_role";
  } catch {
    return false;
  }
}

/**
 * Returns the NAMES (never the values) of variables that hold or look like a Supabase secret:
 * a forbidden name (even if empty), any value containing `sb_secret_`, or a legacy service_role JWT in any variable.
 */
export function findForbiddenSupabaseSecrets(env: Env): string[] {
  const found = new Set<string>();
  for (const [name, value] of Object.entries(env)) {
    if (FORBIDDEN_NAME.test(name)) found.add(name);
    else if (typeof value === "string" && (value.includes("sb_secret_") || isLegacyServiceRoleJwt(value))) found.add(name);
  }
  return [...found].sort();
}

/** Every Function, always: a Supabase secret key anywhere in the environment means we refuse to run. */
export function assertNoSupabaseSecrets(env: Env): void {
  const names = findForbiddenSupabaseSecrets(env);
  if (names.length > 0) throw new GuardError(500, "misconfigured", { forbiddenSupabaseSecret: names });
}

/**
 * `https://<project-ref>.supabase.co` exactly: https, one label before supabase.co, no port, no userinfo,
 * no path, no query. Returns the origin or null. (A custom domain or a wildcard is a new decision, not a default.)
 */
export function supabaseProjectOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const ok =
    u.protocol === "https:" &&
    /^[a-z0-9]+\.supabase\.co$/.test(u.hostname) &&
    u.port === "" &&
    u.username === "" &&
    u.password === "" &&
    u.pathname === "/" &&
    u.search === "" &&
    u.hash === "";
  return ok ? u.origin : null;
}

/** Auth Functions: the public pair must be present and the key must be a publishable one (not legacy, not secret). */
export function assertSupabasePublicPair(env: Env): void {
  if (supabaseProjectOrigin(env.VITE_SUPABASE_URL) === null)
    throw new GuardError(500, "misconfigured", { reason: "VITE_SUPABASE_URL is not https://<project-ref>.supabase.co" });
  if (!/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ""))
    throw new GuardError(500, "misconfigured", { reason: "VITE_SUPABASE_PUBLISHABLE_KEY is missing or not sb_publishable_…" });
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/**
 * Wraps a handler: guards run first, every response is no-store, errors don't leak stacks.
 * Order: forbidden Supabase secrets (always) -> public pair (auth routes) -> Anthropic -> production -> handler.
 * The token and role check (requireSuperAdmin, agent-console-engineer) runs inside the handler, after these.
 */
export function guarded(
  handler: (req: Request, context: Context) => Promise<Response>,
  opts: { production?: boolean; claude?: boolean; auth?: boolean; env?: Env } = {},
) {
  return async (req: Request, context: Context): Promise<Response> => {
    try {
      const env = opts.env ?? process.env;
      assertNoSupabaseSecrets(env);
      if (opts.auth) assertSupabasePublicPair(env);
      if (opts.claude) assertDirectAnthropic(env);
      if (opts.production) assertProduction(context);
      const res = await handler(req, context);
      res.headers.set("cache-control", "no-store");
      return res;
    } catch (e) {
      if (e instanceof GuardError) {
        if (e.detail !== undefined) console.error("guard", context.requestId, e.message, JSON.stringify(e.detail)); // Function log only
        return json(e.status, { error: e.message });
      }
      console.error("unhandled", context.requestId, e); // detail goes to Function logs only
      return json(500, { error: "internal error", requestId: context.requestId });
    }
  };
}
