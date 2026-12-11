// Shape of netlify/functions/proposals.mts (sketch): ONE file serves GET/approve/reject, so it uses ONE of the
// Free plan's 2 code-based rate-limit rules (D-004; windowSize max 180 s). The other rule goes to the Function
// that serves POST /api/chat and POST /api/jobs. See ../../docs/headers-redirects-and-netlify-toml.md.
import type { Config } from "@netlify/functions";
import { guarded, json } from "./guards.ts";

const APPROVE = /^\/api\/proposals\/([a-z0-9-]{8,64})\/approve$/;

export default guarded(async (req) => {
  const m = APPROVE.exec(new URL(req.url).pathname);
  if (req.method !== "POST" || !m) return json(404, { error: "not found" });
  const proposalId = m[1] ?? "";
  // ... requireSuperAdmin(req, "approve") goes here (agent-console-engineer's _lib/auth.ts, built on
  //     _lib/supabase-auth.ts): bearer token, profiles.role, Auth-server check and re-auth window. Then
  //     CONSOLE_COMMITS_ENABLED, the credit budget, load the proposal, commitProposal() (example 03).
  return json(200, { ok: true, proposalId });
}, { production: true, auth: true });

export const config: Config = {
  path: ["/api/proposals/:id", "/api/proposals/:id/approve", "/api/proposals/:id/reject"],
  method: ["GET", "POST"],
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
