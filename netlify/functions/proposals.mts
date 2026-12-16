// GET  /api/proposals/{id}          → 200 Proposal
// POST /api/proposals/{id}/approve  → 200 ApproveResult  (body {diffHash})
// POST /api/proposals/{id}/reject   → 200 RejectResult
// Platform rate-limit rule 2 of 2 (Free plan): 20 / 60 s per IP (doc 04 §5.5, console rules §8).
//
// Approve (doc 04 §4, console rules §1), in this order; each refusal answers its code and makes NO GitHub call:
//   env guard → request guard (incl. #1 x-job-mac) → #2 production → #3 CONSOLE_COMMITS_ENABLED (requireSuperAdmin,
//   before the token is read) → token + role + #4–#7 (verifyAccessToken "approve") → write-token config →
//   app limit 5 per 5 min → #8 credits ≥ 30 (unknown = too low) → #9 strong read `pending` (keep the ETag)
//   → #10 diff hash → #11 re-validation → ETag-conditional claim to `approving` (412 → 409 not_pending)
//   → one fast-forward commit on main (D-003).
// A refusal at #8–#11 writes nothing to the proposal (it stays `pending`); only an audit entry is written.
// After the claim: `committed`, `stale` (409 proposal_stale) or `failed` (502 commit_failed; main is re-read first).
// GITHUB_TOKEN (Contents read/write, D-005) is named in this file only.
import type { Config, Context } from "@netlify/functions";
import type { VerifiedCaller } from "../../src/types/auth.ts";
import type { ApiErrorCode, ApproveResult, Proposal, RejectResult } from "../../src/types/console.ts";
import { createGuard } from "./_lib/auth.ts";
import { audit, readWithEtag, store } from "./_lib/blobs.ts";
import { creditEstimate, MIN_CREDITS, recordCommit } from "./_lib/credits.ts";
import { deps } from "./_lib/deps.ts";
import { commitProposal, countMainCommitsSince, findCommitForProposal, ghConfig, GitHubError, PathConflictError, StaleError, type CommitFile, type GhConfig } from "./_lib/github.ts";
import { apiError, json, log, readJsonObject } from "./_lib/http.ts";
import { diffHash, diffHashMatches, PROPOSAL_ID, publicProposal, revalidate, type StoredProposal } from "./_lib/proposals.ts";
import { hit, LIMITS } from "./_lib/ratelimit.ts";

const readGuard = createGuard(["GET", "HEAD"], "proposals");
const postGuard = createGuard(["POST"], "proposals");

export default async (req: Request, context: Context): Promise<Response> => {
  const id = context.params?.id ?? "";
  const action = context.params?.action;

  if (action === undefined) {
    const caller = await readGuard(req, "standard");
    if (caller instanceof Response) return caller;
    const p = await own(id, caller);
    return p ? json(200, publicProposal(p.data) satisfies Proposal) : apiError("not_found");
  }
  if (action === "approve") return approve(req, id, context.deploy?.context ?? "");
  const caller = await postGuard(req, "standard");
  if (caller instanceof Response) return caller;
  if (action === "reject") return reject(id, caller);
  return apiError("not_found");
};

/** Strong read of a proposal that belongs to the caller; another user's proposal is "not found" (no probing). */
async function own(id: string, caller: VerifiedCaller): Promise<{ data: StoredProposal; etag: string } | null> {
  if (!PROPOSAL_ID.test(id)) return null;
  const p = await readWithEtag<StoredProposal>(store("proposals"), id);
  return p && p.data.createdFor === caller.userId ? p : null;
}

async function reject(id: string, caller: VerifiedCaller): Promise<Response> {
  const p = await own(id, caller);
  if (!p) return apiError("not_found");
  if (p.data.status !== "pending") return apiError("not_pending");
  const res = await store("proposals").setJSON(id, { ...p.data, status: "rejected" }, { onlyIfMatch: p.etag });
  if (!res.modified) return apiError("not_pending");
  await audit({ action: "reject", user: caller.userId, session: caller.sessionId, proposal: id, outcome: "rejected" });
  const body: RejectResult = { status: "rejected" };
  return json(200, body);
}

async function approve(req: Request, id: string, deployContext: string): Promise<Response> {
  // #1–#7 (and the env and request guards) in requireSuperAdmin; #2/#3 before the token is even read.
  const caller = await postGuard(req, "approve", { deployContext });
  if (caller instanceof Response) return caller;

  const refuse = async (code: ApiErrorCode, extra: Record<string, unknown> = {}) => {
    await audit({ action: "approve", user: caller.userId, session: caller.sessionId, proposal: id, outcome: code, ...extra });
    log({ route: "approve", status: apiError(code).status, code, proposal: id });
    return apiError(code);
  };

  const gh = ghConfig(deps().env().GITHUB_TOKEN);
  if (!gh) {
    log({ route: "approve", status: 500, code: "misconfigured", problems: ["GITHUB_TOKEN|GITHUB_OWNER|GITHUB_REPO"] });
    return apiError("misconfigured");
  }
  if (!(await hit("approve", caller.userId, LIMITS.approvePer5Min))) return refuse("rate_limited");

  // #8 credits. Unknown (null) counts as too low: fail closed (D-004). Deploys since the baseline include every commit on
  // main, git pushes too (review F-02): one read with the token this route already holds, no write.
  const credits = await creditEstimate((since) => countMainCommitsSince(gh, since));
  if (credits === null || !(credits >= MIN_CREDITS)) return refuse("credit_budget_low", { credits });

  // #9 strong read; keep the ETag for the claim. Nothing is written before the claim.
  const p = await own(id, caller);
  if (!p) return refuse("not_found");
  if (p.data.status !== "pending") return refuse("not_pending");

  // #10 diff hash: recomputed from the stored record, compared in constant time.
  const body = await readJsonObject(req, 4 * 1024);
  if (!diffHashMatches(p.data, body?.diffHash)) return refuse("proposal_changed");

  // #11 re-validate the stored files now; never trust the proposal-time check.
  const v = revalidate(p.data.files);
  if (!v.ok) return refuse("proposal_invalid", { violations: v.violations.slice(0, 20) });

  // Claim: conditioned on #9's ETag, so nothing can change between the checks and the claim; a double approve loses here.
  const claim = await store("proposals").setJSON(id, { ...p.data, status: "approving" }, { onlyIfMatch: p.etag });
  if (!claim.modified) return refuse("not_pending", { stage: "claim" });

  const hash = diffHash(p.data);
  const base = { user: caller.userId, session: caller.sessionId, proposal: id, diffHash: hash, signedInAt: caller.lastSignInAt, aal: caller.aal };
  try {
    const { commitSha } = await commitProposal(gh, {
      id, agentName: p.data.agentName, summary: p.data.summary, baseSha: p.data.baseSha, files: commitFiles(p.data),
    });
    return await committed(p.data, gh, commitSha, base);
  } catch (err) {
    if (err instanceof StaleError) {
      await settle(id, "stale");
      await audit({ action: "approve", outcome: "proposal_stale", ...base });
      log({ route: "approve", status: 409, code: "proposal_stale", proposal: id });
      return apiError("proposal_stale");
    }
    if (err instanceof PathConflictError) {
      // Refused before any write (a path is an existing folder or sits under a file): nothing to look for on main.
      await settle(id, "failed");
      await audit({ action: "approve", outcome: "proposal_invalid", stage: "tree", ...base });
      log({ route: "approve", status: 422, code: "proposal_invalid", stage: "tree", proposal: id });
      return apiError("proposal_invalid");
    }
    // Ambiguous failure (timeout, 5xx): the commit may have landed. Re-read main before calling it failed.
    const status = err instanceof GitHubError ? err.status : 0;
    const landed = await findCommitForProposal(gh, id).catch(() => null);
    if (landed) return await committed(p.data, gh, landed, base);
    await settle(id, "failed");
    await audit({ action: "approve", outcome: "commit_failed", githubStatus: status, ...base });
    log({ route: "approve", status: 502, code: "commit_failed", proposal: id, githubStatus: status });
    return apiError("commit_failed");
  }
}

function commitFiles(p: StoredProposal): CommitFile[] {
  return p.files.map((f) => (f.action === "delete" ? { path: f.path, action: "delete" } : { path: f.path, action: f.action, content: f.content }));
}

/** After the claim only `approving` may move on, so these writes are conditional on that state. */
async function settle(id: string, status: "stale" | "failed" | "committed", patch: Partial<StoredProposal> = {}): Promise<void> {
  const s = store("proposals");
  for (let i = 0; i < 4; i++) {
    const cur = await readWithEtag<StoredProposal>(s, id);
    if (!cur || cur.data.status !== "approving") return;
    const r = await s.setJSON(id, { ...cur.data, ...patch, status }, { onlyIfMatch: cur.etag });
    if (r.modified) return;
  }
}

async function committed(p: StoredProposal, gh: GhConfig, commitSha: string, base: Record<string, unknown>): Promise<Response> {
  const commitUrl = `https://github.com/${gh.owner}/${gh.repo}/commit/${commitSha}`;
  await settle(p.id, "committed", { commitSha, commitUrl });
  await recordCommit().catch(() => undefined);   // credit ledger: one production deploy = 15 credits
  await audit({ action: "approve", outcome: "committed", commitSha, ...base });
  log({ route: "approve", status: 200, proposal: p.id, commitSha });
  const result: ApproveResult = { status: "committed", commitSha, commitUrl };
  return json(200, result);
}

export const config: Config = {
  path: ["/api/proposals/:id", "/api/proposals/:id/:action"],
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] },   // platform rule 2 of 2
};
