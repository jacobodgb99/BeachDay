// POST /api/jobs {agentId, instruction, continueJobId?, revisesProposalId?} → 202 {jobId}
// GET  /api/jobs/{id} → 200 JobStatus (poll every 2–3 s; strong read)
// GET  /api/jobs[?agentId=<id>] → 200 JobStatus[] (the caller's 20 most recent jobs, newest first)
// Doc 04 §3.2, auth.md §8. No platform rate-limit rule: Blobs counters per verified `sub` (doc 04 §5.5):
// create 5/min, ≤ 2 queued or running, ≤ 10 a day; poll 60/min.
// The enqueue writes a MACed JobIdentity (JOB_HMAC_KEY) and invokes the background run with only the job id and the
// MAC header. This Function holds no GitHub token: agent-run reads main's HEAD with the read-only token itself.
import type { Config, Context } from "@netlify/functions";
import type { JobCreated, JobsResponse, JobStatus } from "../../src/types/console.ts";
import { loadAgent } from "./_lib/agents.ts";
import { createGuard } from "./_lib/auth.ts";
import { casUpdate, readWithEtag, store } from "./_lib/blobs.ts";
import { deps } from "./_lib/deps.ts";
import { apiError, json, log, methodNotAllowed, readJsonObject } from "./_lib/http.ts";
import { claimActiveSlot, JOB_ID, jobKey, jobStatus, newJobId, releaseActiveSlot, signJobIdentity, type JobRecord } from "./_lib/jobs.ts";
import { PROPOSAL_ID, type StoredProposal } from "./_lib/proposals.ts";
import { hit, LIMITS, MAX_RUNNING_JOBS, remaining } from "./_lib/ratelimit.ts";

const guard = createGuard(["GET", "HEAD", "POST"], "jobs");

interface RecentJobs { jobs: { id: string; agentId: string }[] }
const recentKey = (userId: string) => `recent/${userId}`;

export default async (req: Request, context: Context): Promise<Response> => {
  const caller = await guard(req, "standard");
  if (caller instanceof Response) return caller;
  const id = context.params?.id;

  if (id !== undefined) {
    if (req.method === "POST") return methodNotAllowed(["GET", "HEAD"]);
    if (!(await hit("job-poll", caller.userId, LIMITS.jobPollPerMin))) return apiError("rate_limited");
    if (!JOB_ID.test(id)) return apiError("not_found");
    const job = await readWithEtag<JobRecord>(store("jobs"), jobKey(id));
    if (!job || job.data.userId !== caller.userId) return apiError("not_found");
    const status: JobStatus = jobStatus(job.data);
    return json(200, status);
  }

  if (req.method !== "POST") {
    if (!(await hit("job-poll", caller.userId, LIMITS.jobPollPerMin))) return apiError("rate_limited");
    const agentId = new URL(req.url).searchParams.get("agentId");
    if (agentId !== null && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(agentId)) return apiError("invalid_request");
    const recent = ((await store("jobs").get(recentKey(caller.userId), { type: "json", consistency: "strong" })) as RecentJobs | null)?.jobs ?? [];
    const list: JobStatus[] = [];
    for (const e of recent) {
      if (list.length >= 20) break;
      if (agentId !== null && e.agentId !== agentId) continue;
      const j = (await store("jobs").get(jobKey(e.id), { type: "json", consistency: "strong" })) as JobRecord | null;
      if (j && j.userId === caller.userId) list.push(jobStatus(j));
    }
    const out: JobsResponse = list;
    return json(200, out);
  }
  if (!(await hit("job-create", caller.userId, LIMITS.jobCreatePerMin))) return apiError("rate_limited");

  const body = await readJsonObject(req, 32 * 1024);
  const instruction = body?.instruction;
  if (!body || typeof instruction !== "string" || instruction.trim() === "" || instruction.length > 8000) return apiError("invalid_request");
  const cont = body.continueJobId, rev = body.revisesProposalId;
  if (cont !== undefined && (typeof cont !== "string" || !JOB_ID.test(cont))) return apiError("invalid_request");
  if (rev !== undefined && (typeof rev !== "string" || !PROPOSAL_ID.test(rev))) return apiError("invalid_request");
  if (cont !== undefined && rev !== undefined) return apiError("invalid_request");

  const agent = await loadAgent(body.agentId);
  if (!agent) return apiError("not_found");

  let baseSha: string | null = null;
  if (typeof cont === "string") {
    const prev = await readWithEtag<JobRecord>(store("jobs"), jobKey(cont));
    if (!prev || prev.data.userId !== caller.userId || prev.data.agentId !== agent.summary.id || prev.data.state !== "needs_continue") return apiError("not_found");
    baseSha = prev.data.baseSha;    // Continue resumes on the same base commit
  }
  if (typeof rev === "string") {
    const p = await readWithEtag<StoredProposal>(store("proposals"), rev);
    if (!p || p.data.createdFor !== caller.userId || p.data.agentId !== agent.summary.id) return apiError("not_found");
  }

  const jobId = newJobId();
  const nowMs = deps().now();
  const identity = signJobIdentity(jobId, caller.userId, Math.floor(nowMs / 1000));
  if (!identity) {
    log({ route: "jobs", status: 500, code: "misconfigured", problems: ["JOB_HMAC_KEY"] });
    return apiError("misconfigured");
  }

  // Caps: ≤ 10 a day (peek first so a refused request doesn't use up the day), then ≤ 2 active (atomic), then count.
  if ((await remaining("jobs-day", caller.userId, LIMITS.jobsPerDay)) <= 0) return apiError("rate_limited");
  if (!(await claimActiveSlot(caller.userId, jobId, MAX_RUNNING_JOBS))) return apiError("rate_limited");
  if (!(await hit("jobs-day", caller.userId, LIMITS.jobsPerDay))) {
    await releaseActiveSlot(caller.userId, jobId);
    return apiError("rate_limited");
  }

  const at = new Date(nowMs).toISOString();
  const record: JobRecord = {
    jobId, agentId: agent.summary.id, userId: caller.userId, instruction,
    continueJobId: typeof cont === "string" ? cont : null,
    revisesProposalId: typeof rev === "string" ? rev : null,
    identity, state: "queued", createdAt: at, updatedAt: at,
    events: [{ at, text: "queued" }], proposalId: null, error: null,
    baseSha, owner: null, heartbeatAt: null, rounds: 0, tokens: 0,
  };
  const created = await store("jobs").setJSON(jobKey(jobId), record, { onlyIfNew: true });
  if (!created.modified) return apiError("invalid_request");   // id collision: practically impossible
  await casUpdate<RecentJobs>(store("jobs"), recentKey(caller.userId), (cur) =>
    ({ jobs: [{ id: jobId, agentId: agent.summary.id }, ...(cur?.jobs ?? [])].slice(0, 50) }));

  // Review F-04: the MAC goes only to our own site, from Netlify's URL variable, never to the host the request names.
  const target = agentRunUrl();
  if (!target) log({ route: "jobs", status: 500, code: "misconfigured", problems: ["URL"] });
  const invoked = target !== null && (await invokeRun(target, jobId, identity.mac));
  if (!invoked) {
    await store("jobs").setJSON(jobKey(jobId), { ...record, state: "failed", error: "agent_failed", updatedAt: new Date(deps().now()).toISOString() });
    await releaseActiveSlot(caller.userId, jobId);
  }
  log({ route: "jobs", status: 202, user: caller.userId, job: jobId, agent: agent.summary.id, invoked });
  const res: JobCreated = { jobId };
  return json(202, res);
};

/**
 * The agent-run address, built from Netlify's read-only `URL` (the site's main address; with DEPLOY_URL absent at runtime,
 * per docs.netlify.com/build/functions/environment-variables, it is the one URL a Function can rely on). https only, except
 * http on localhost for `netlify dev`. Null when missing or malformed: the job fails closed and no MAC leaves the Function.
 */
function agentRunUrl(): string | null {
  const raw = deps().env().URL;
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const local = u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
  if ((u.protocol !== "https:" && !local) || u.username || u.password) return null;
  return new URL("/api/agent-run", u.origin).toString();
}

/** Starts the background Function with only the job id; the MAC travels in a header (payload limit 256 KB). */
async function invokeRun(url: string, jobId: string, mac: string): Promise<boolean> {
  try {
    const res = await deps().fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-job-mac": mac },
      body: JSON.stringify({ jobId }),
      signal: AbortSignal.timeout(8000),
    });
    return res.status === 202 || res.ok;
  } catch {
    return false;
  }
}

export const config: Config = { path: ["/api/jobs", "/api/jobs/:id"] };
