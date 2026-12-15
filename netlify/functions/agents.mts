// GET /api/agents → 200 AgentSummary[] (doc 04 §2, §5.2 route table). No platform rate-limit rule (Free has 2):
// a Blobs counter of 60/min per verified `sub`. The list never ships as a static file (D-004: static is public).
import type { Config } from "@netlify/functions";
import type { AgentsResponse } from "../../src/types/console.ts";
import { listAgents } from "./_lib/agents.ts";
import { createGuard } from "./_lib/auth.ts";
import { apiError, json, log } from "./_lib/http.ts";
import { hit, LIMITS } from "./_lib/ratelimit.ts";

const guard = createGuard(["GET", "HEAD"], "agents");

export default async (req: Request): Promise<Response> => {
  const caller = await guard(req, "standard");
  if (caller instanceof Response) return caller;
  if (!(await hit("agents", caller.userId, LIMITS.agentsPerMin))) return apiError("rate_limited");
  const agents: AgentsResponse = await listAgents();
  log({ route: "agents", status: 200, user: caller.userId, count: agents.length });
  return json(200, agents);
};

export const config: Config = { path: "/api/agents" };
