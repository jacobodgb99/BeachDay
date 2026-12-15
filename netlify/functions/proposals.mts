// GET  /api/proposals/{id}          → 200 Proposal
// POST /api/proposals/{id}/approve  → 200 ApproveResult  (body {diffHash})
// POST /api/proposals/{id}/reject   → 200 RejectResult
// Platform rate-limit rule 2 of 2 (Free plan): 20 / 60 s per IP (doc 04 §5.5, console rules §8).
//
// Approve (doc 04 §4, console rules §1), in this order; each refusal answers its code and makes NO GitHub call:
//   env guard → request guard (incl. #1 x-job-mac) → #2 production → #3 CONSOLE_COMMITS_ENABLED (all in requireSuperAdmin,
//   before the token is read) → token + role + #4–#7 (verifyAccessToken "approve") → app limit 5 per 5 min →
//   #8 credits ≥ 30 (unknown = too low) → #9 strong read `pending` (keep the ETag) → #10 diff hash → #11 re-validation
//   → ETag-conditional claim to `approving` (412 → 409 not_pending) → one fast-forward commit on main (D-003).
// A refusal at #8–#11 writes nothing to the proposal (it stays `pending`); only an audit entry is written.
// After the claim: `committed`, `stale` (409 proposal_stale) or `failed` (502 commit_failed).
// GITHUB_TOKEN (Contents read/write, D-005) is named in this file only.
import type { Config, Context } from "@netlify/functions";
import type { ApproveResult, RejectResult, VerifiedCaller } from "../../src/types/auth.ts" with { "resolution-mode": "import" } extends never ? never : never;
