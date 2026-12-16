// Credit estimate for Approve check #8 (D-004: 300 credits a month, each production deploy 15; console rules §1 #8).
//
// Source of truth (decided here, doc 04 §5.5): a BASELINE the lead types into the console from Netlify's usage page
// ("credits used this cycle"), stored in Blobs with its time, plus a LEDGER of what the console itself spent since:
// 15 per approved commit (one production deploy) and 2 per change job (≈ 1.7 credits per 10-minute run).
//   estimate = 300 − baseline.creditsUsed − 15 × deploys since baseline − 2 × jobs since baseline
//   deploys  = max(console commits in the ledger, ALL commits on main since the baseline)      (review F-02)
// Approve (#8) passes a counter that reads main with the token it already holds, so plain git pushes, which deploy too and
// which the ledger never sees, are subtracted. Every console commit is also a commit on main, so the max never counts one
// twice; the ledger only matters if GitHub's list is short. A counter that fails makes the estimate unknown (refuse).
// GET /api/budget holds no GitHub token (SEC-04), so it shows the ledger-only figure; Approve may refuse below it.
// Unknown (no baseline, a baseline older than 7 days or dated in the future) counts as too low: fail closed.
// Why Blobs and not an env var: on Netlify a changed env var reaches Functions only after a new deploy, which itself
// costs 15 credits; a Blobs value takes effect at once, so the lead can always unblock Approve by refreshing it.
// Not seen at all: other compute (Functions, builds that fail). That is why the baseline expires.
import type { BudgetState, BudgetStatus } from "../../../src/types/console.ts";
import { casUpdate, store } from "./blobs.ts";
import { deps } from "./deps.ts";

export const MONTHLY_CREDITS = 300;
export const DEPLOY_CREDITS = 15;
export const JOB_CREDITS = 2;
export const MIN_CREDITS = 30;          // refuse below (D-004)
export const CONFIRM_BELOW = 60;        // the console asks for a second confirmation below
export const BASELINE_MAX_AGE_DAYS = 7;

const BASELINE_KEY = "credits/baseline";
const LEDGER_KEY = "credits/ledger";
const LEDGER_KEEP_MS = 40 * 86_400_000;

export interface Baseline {
  readonly creditsUsed: number;
  readonly setAt: string;     // ISO 8601 UTC
  readonly setBy: string;     // `sub`
}
interface Ledger {
  commits: number[];          // epoch ms
  jobs: number[];
}

/** Commits on main since an ISO time; throws when it can't tell. */
export type MainCommitCounter = (sinceIso: string) => Promise<number>;

export async function budgetStatus(countMainCommits?: MainCommitCounter): Promise<BudgetStatus> {
  const s = store("counters");
  const now = deps().now();
  const baseline = (await s.get(BASELINE_KEY, { type: "json", consistency: "strong" })) as Baseline | null;
  const ledger = ((await s.get(LEDGER_KEY, { type: "json", consistency: "strong" })) as Ledger | null) ?? { commits: [], jobs: [] };
  const setAtMs = baseline ? Date.parse(baseline.setAt) : NaN;
  const valid = baseline !== null && Number.isFinite(setAtMs) && setAtMs <= now + 60_000 &&
    now - setAtMs <= BASELINE_MAX_AGE_DAYS * 86_400_000 && Number.isInteger(baseline.creditsUsed) &&
    baseline.creditsUsed >= 0 && baseline.creditsUsed <= MONTHLY_CREDITS;
  const ledgerCommits = valid ? ledger.commits.filter((t) => t > setAtMs).length : 0;
  let mainCommits: number | null = 0;
  if (valid && countMainCommits) {
    try {
      const n = await countMainCommits(baseline.setAt);
      mainCommits = Number.isInteger(n) && n >= 0 ? n : null;
    } catch {
      mainCommits = null;                                     // can't tell: unknown, which refuses
    }
  }
  const commitsSince = Math.max(ledgerCommits, mainCommits ?? 0);
  const jobsSince = valid ? ledger.jobs.filter((t) => t > setAtMs).length : 0;
  const estimateLeft = valid && mainCommits !== null
    ? MONTHLY_CREDITS - baseline.creditsUsed - DEPLOY_CREDITS * commitsSince - JOB_CREDITS * jobsSince
    : null;
  const state: BudgetState = estimateLeft === null ? "unknown" : estimateLeft < MIN_CREDITS ? "refuse" : estimateLeft < CONFIRM_BELOW ? "confirm" : "ok";
  return {
    monthlyCredits: MONTHLY_CREDITS,
    baseline: baseline && valid ? { creditsUsed: baseline.creditsUsed, setAt: baseline.setAt } : null,
    baselineExpiresAt: valid ? new Date(setAtMs + BASELINE_MAX_AGE_DAYS * 86_400_000).toISOString() : null,
    commitsSince, jobsSince, estimateLeft, state, minCredits: MIN_CREDITS, confirmBelow: CONFIRM_BELOW,
  };
}

/** #8: the estimate, or null when unknown (the caller treats null as too low). Approve always passes the main counter. */
export async function creditEstimate(countMainCommits: MainCommitCounter): Promise<number | null> {
  return (await budgetStatus(countMainCommits)).estimateLeft;
}

export async function setBaseline(creditsUsed: number, userId: string): Promise<void> {
  const value: Baseline = { creditsUsed, setAt: new Date(deps().now()).toISOString(), setBy: userId };
  // Last writer wins is fine here: the lead is the only writer, and the route audits every write.
  await store("counters").setJSON(BASELINE_KEY, value);
}

async function record(kind: keyof Ledger): Promise<void> {
  const now = deps().now();
  await casUpdate<Ledger>(store("counters"), LEDGER_KEY, (cur) => {
    const l: Ledger = { commits: (cur?.commits ?? []).filter((t) => now - t < LEDGER_KEEP_MS), jobs: (cur?.jobs ?? []).filter((t) => now - t < LEDGER_KEEP_MS) };
    l[kind].push(now);
    return l;
  });
}

export const recordCommit = () => record("commits");
export const recordJob = () => record("jobs");
