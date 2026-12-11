// Shape of netlify/functions/approve.mts (sketch). Path and method routing plus a
// code-based rate-limit rule (Free plan allows 2 rules per project; windowSize max 180 s).
import type { Config } from "@netlify/functions";
import { guarded, json } from "./guards.ts";

export default guarded(async (req) => {
  const { proposalId } = (await req.json()) as { proposalId?: string };
  if (!proposalId || !/^[a-z0-9-]{8,64}$/.test(proposalId)) return json(400, { error: "bad proposalId" });
  // ... session + CSRF guard, load proposal, commitProposal() (agent-console-engineer example 03)
  return json(200, { ok: true, proposalId });
}, { production: true });

export const config: Config = {
  path: "/api/approve",
  method: ["POST"],
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
