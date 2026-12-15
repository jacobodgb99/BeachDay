// GET  /api/budget → 200 BudgetStatus (credit estimate used by Approve check #8, D-004)
// POST /api/budget {creditsUsed} → 200 BudgetStatus: the lead records "credits used" from Netlify's usage page.
// Design and formula: _lib/credits.ts. GET: standard guard. POST: the APPROVE guard (production, kill switch, a sign-in within
// 600 s and getUser), because the baseline feeds Approve check #8 (Juno's review). Blobs counter 30/min (no platform rule left).
import type { Config, Context } from "@netlify/functions";
import type { BudgetUpdate } from "../../src/types/console.ts";
import { createGuard } from "./_lib/auth.ts";
import { audit } from "./_lib/blobs.ts";
import { budgetStatus, MONTHLY_CREDITS, setBaseline } from "./_lib/credits.ts";
import { apiError, json, log, readJsonObject } from "./_lib/http.ts";
import { hit, LIMITS } from "./_lib/ratelimit.ts";

const guard = createGuard(["GET", "HEAD", "POST"], "budget");

export default async (req: Request, context: Context): Promise<Response> => {
  const caller = req.method === "POST"
    ? await guard(req, "approve", { deployContext: context.deploy?.context ?? "" })
    : await guard(req, "standard");
  if (caller instanceof Response) return caller;
  if (!(await hit("budget", caller.userId, LIMITS.budgetPerMin))) return apiError("rate_limited");

  if (req.method === "POST") {
    const body = await readJsonObject(req, 1024);
    const used: BudgetUpdate["creditsUsed"] | undefined = typeof body?.creditsUsed === "number" ? body.creditsUsed : undefined;
    if (typeof used !== "number" || !Number.isInteger(used) || used < 0 || used > MONTHLY_CREDITS) return apiError("invalid_request");
    await setBaseline(used, caller.userId);
    await audit({ action: "credit_baseline", user: caller.userId, session: caller.sessionId, creditsUsed: used });
    log({ route: "budget", status: 200, user: caller.userId, creditsUsed: used });
  }
  return json(200, await budgetStatus());
};

export const config: Config = { path: "/api/budget" };
