// Guards every Beach Day console Function runs before doing work.
// Sources: Functions API https://docs.netlify.com/build/functions/api/ ,
// rate limiting https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/ ,
// AI Gateway https://docs.netlify.com/build/ai-gateway/overview/
import type { Config, Context } from "@netlify/functions";

export class GuardError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

/** Fail closed unless the gateway is off and our own key is present (D-004 credit trap). */
export function assertDirectAnthropic(env: Record<string, string | undefined>): void {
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

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/** Wraps a handler: guards run first, every response is no-store, errors don't leak stacks. */
export function guarded(
  handler: (req: Request, context: Context) => Promise<Response>,
  opts: { production?: boolean; claude?: boolean; env?: Record<string, string | undefined> } = {},
) {
  return async (req: Request, context: Context): Promise<Response> => {
    try {
      const env = opts.env ?? process.env;
      if (opts.claude) assertDirectAnthropic(env);
      if (opts.production) assertProduction(context);
      const res = await handler(req, context);
      res.headers.set("cache-control", "no-store");
      return res;
    } catch (e) {
      if (e instanceof GuardError) return json(e.status, { error: e.message });
      console.error("unhandled", context.requestId, e); // detail goes to Function logs only
      return json(500, { error: "internal error", requestId: context.requestId });
    }
  };
}
