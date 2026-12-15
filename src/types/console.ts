// /api contract between the console Functions (netlify/functions/*.mts) and the console UI (src/console/**).
// Sources: docs/04-agent-console.md §2–§5, docs/security/console-rules.md §1–§2, docs/architecture/auth.md §2.
// Owner: software-architect (Ellis); implemented by agent-console-engineer (Otto).
// Functions import this file with `import type` only (console rules §5). The one runtime value,
// API_ERROR_STATUS, is a code list for the browser and tests; Functions may use `typeof API_ERROR_STATUS`.
// Every string the browser renders from these shapes goes through textContent, never innerHTML.

import type { AuthFailureCode, GateFailureCode } from "./auth.ts";

// ─── Errors ─────────────────────────────────────────────────────────────────

/** Request-guard refusals (console rules §2). `no_token` and `job_mac_not_accepted` live in auth.ts. */
export type RequestGuardFailureCode = "method_not_allowed" | "credentials_in_url" | "cross_site";

/** Approve route logic, doc 04 §4 checks #8–#11 and the claim. */
export type ApproveFailureCode = "credit_budget_low" | "not_pending" | "proposal_changed" | "proposal_invalid";

/**
 * Route codes beyond the guard and Approve checks. Listed in doc 04 §5.2 and console rules §2 (adopted 2026-12-15).
 */
export type RouteFailureCode =
  | "invalid_request"   // 400: body isn't JSON, fails the schema, or is over a size cap
  | "not_found"         // 404: unknown agent, job, proposal or conversation, or one that isn't the caller's
  | "rate_limited"      // 429: an app-level Blobs counter (doc 04 §5.5) is used up
  | "budget_exhausted"  // 429: AGENT_DAILY_TOKEN_BUDGET is used up
  | "proposal_stale"    // 409: Approve after the claim found a proposed path changed on main since baseSha
  | "commit_failed";    // 502: GitHub refused or failed after the claim; the proposal is `failed`

export type ApiErrorCode =
  | AuthFailureCode
  | GateFailureCode
  | RequestGuardFailureCode
  | ApproveFailureCode
  | RouteFailureCode;

/** Body of every refusal: exactly this, with `Cache-Control: no-store`. Never prose or upstream detail. */
export interface ApiErrorBody {
  readonly error: ApiErrorCode;
}

/**
 * Every code with its one HTTP status. The console maps codes to Wren's copy; tests check bodies against it.
 * `satisfies` makes a missing or unknown code a compile error.
 * Note: Netlify's platform rate-limit rules (chat, proposals) answer 429 themselves, without this body.
 */
export const API_ERROR_STATUS = {
  credentials_in_url: 400,
  invalid_request: 400,
  no_token: 401,
  invalid_token: 401,
  reauth_required: 401,
  mfa_required: 401,
  cross_site: 403,
  job_mac_not_accepted: 403,
  not_super_admin: 403,
  not_production: 403,
  commits_disabled: 403,
  not_found: 404,
  method_not_allowed: 405,
  credit_budget_low: 409,
  not_pending: 409,
  proposal_changed: 409,
  proposal_stale: 409,
  proposal_invalid: 422,
  rate_limited: 429,
  budget_exhausted: 429,
  misconfigured: 500,
  commit_failed: 502,
  auth_unavailable: 503,
} as const satisfies Record<ApiErrorCode, 400 | 401 | 403 | 404 | 405 | 409 | 422 | 429 | 500 | 502 | 503>;

// ─── Agents: GET /api/agents → 200 AgentSummary[] ───────────────────────────

/** Claude Code `model` aliases (doc 04 §2). Omitted or `inherit` resolves to opus. */
export type ModelAlias = "opus" | "sonnet" | "haiku" | "fable" | "inherit";

/** The allow-listed API model IDs (doc 04 §2 table, checked 2026-12). Anything else is never passed to the API. */
export type ClaudeModelId = "claude-opus-5-5" | "claude-sonnet-5-5" | "claude-haiku-5-5" | "claude-fable-5-2";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** A file in the agent's knowledge folder, e.g. "knowledge/software-architect/docs/typescript-strictness.md". */
export interface KnowledgeFile {
  readonly path: string;   // repo-relative, forward slashes
  readonly title: string;  // first Markdown heading, else the file name
}

/** One `.claude/agents/*.md` file of the deployed commit, as the console shows it. No secrets, no system prompt. */
export interface AgentSummary {
  readonly id: string;                                    // file name without `.md`; used as agentId everywhere
  readonly name: string;                                  // frontmatter `name`
  readonly persona: string | null;                        // first name from the `## Personality` section ("Ellis"); null if none
  readonly description: string;                           // frontmatter `description`
  readonly model: ModelAlias | ClaudeModelId | null;      // frontmatter `model` as written; null when omitted
  readonly modelId: ClaudeModelId;                        // what /api/chat and jobs actually call
  readonly effort: Effort | null;                         // frontmatter `effort`; null when omitted
  readonly personality: string;                           // plain-text excerpt of `## Personality`
  readonly skills: readonly string[];                     // frontmatter `skills`
  readonly knowledge: readonly KnowledgeFile[];           // knowledge/<id>/** (docs and examples), sorted by path
}

export type AgentsResponse = readonly AgentSummary[];

// ─── Chat: POST /api/chat → 200 text/event-stream ───────────────────────────

/**
 * The browser sends only the new message. History lives on the server (Blobs `conversations/{id}`, owned by the
 * caller's `sub`): OWASP, "Conversation history received from the client is untrusted input" (doc 04 §3.1).
 * `conversationId: null` starts a new conversation; the id comes back in the `done` event.
 * A conversation belongs to one agent: a mismatched agentId gets 404 not_found.
 */
export interface ChatRequest {
  readonly agentId: string;
  readonly conversationId: string | null;
  readonly text: string;                  // 1–8000 characters, else 400 invalid_request
}

/** Why the model stopped. Otto maps any other SDK value to "other". */
export type ChatStopReason = "end_turn" | "max_tokens" | "refusal" | "other";

/** In-stream failures (the HTTP status is already 200). Pre-stream failures are normal ApiErrorBody responses. */
export type ChatStreamErrorCode =
  | "agent_busy"    // Claude 429 or 529: try again in a minute
  | "agent_failed"; // anything else, including the 55 s guard; the user's message was not saved

/**
 * Wire format, one SSE frame per event (decided; doc 04 §3.1):
 *   event: <name>\n
 *   data: <JSON of `data`>\n
 *   \n
 * Order: zero or more `delta`, then exactly one `done` or `error`, then the stream closes.
 * Lines starting with ":" are keep-alive comments; the reader ignores them. Read it with fetch + getReader
 * (EventSource can't POST or send the Authorization header).
 */
export type ChatStreamEvent =
  | { readonly event: "delta"; readonly data: { readonly text: string } }
  | { readonly event: "done"; readonly data: { readonly conversationId: string; readonly stopReason: ChatStopReason } }
  | { readonly event: "error"; readonly data: { readonly error: ChatStreamErrorCode } };

export type ChatStreamEventName = ChatStreamEvent["event"];

// ─── Jobs: POST /api/jobs → 202 JobCreated · GET /api/jobs/{id} → 200 JobStatus ──

export interface JobRequest {
  readonly agentId: string;
  readonly instruction: string;           // what to change, 1–8000 characters
  readonly continueJobId?: string;        // "Continue" after needs_continue: same agent, resumes its saved messages
  readonly revisesProposalId?: string;    // "Ask agent to revise": the new job sees that proposal and the feedback
}

export interface JobCreated {
  readonly jobId: string;
}

export type JobState = "queued" | "running" | "done" | "needs_continue" | "failed" | "cancelled";

/** Why a job ended in `failed`. */
export type JobFailureCode = "agent_failed" | "budget_exhausted" | "proposal_invalid";

/** One progress line, e.g. "read src/score/score.ts". Server-written from tool calls; render as text. */
export interface JobEvent {
  readonly at: string;                    // ISO 8601 UTC instant
  readonly text: string;
}

/** Polled every 2–3 s with a strong-consistency read (doc 04 §3.2 step 4). */
export interface JobStatus {
  readonly jobId: string;
  readonly agentId: string;
  readonly state: JobState;
  readonly createdAt: string;             // ISO 8601 UTC
  readonly updatedAt: string;             // ISO 8601 UTC
  readonly events: readonly JobEvent[];   // oldest first
  readonly proposalId: string | null;     // set when state is "done" and the agent proposed a change
  readonly error: JobFailureCode | null;  // set only when state is "failed"
}

/** GET /api/jobs[?agentId=] → 200: the caller's recent jobs, newest first, at most 20. */
export type JobsResponse = readonly JobStatus[];

// ─── Credit budget: GET /api/budget → 200 BudgetStatus · POST /api/budget BudgetUpdate → 200 BudgetStatus ──
// Feeds Approve check #8 and its double-confirm (D-004). Formula: netlify/functions/_lib/credits.ts (Otto).

/** ok: approve · confirm: ask twice (below confirmBelow) · refuse: below minCredits · unknown: no fresh baseline, refuse. */
export type BudgetState = "ok" | "confirm" | "refuse" | "unknown";

export interface BudgetStatus {
  readonly monthlyCredits: number;                                                   // 300 on Free
  readonly baseline: { readonly creditsUsed: number; readonly setAt: string } | null; // last value the lead entered; setAt ISO UTC
  readonly baselineExpiresAt: string | null;                                         // ISO UTC; after it the estimate is unknown
  readonly commitsSince: number;                                                     // production deploys since the baseline
  readonly jobsSince: number;                                                        // background jobs since the baseline
  readonly estimateLeft: number | null;                                              // null = unknown, counts as too low
  readonly state: BudgetState;
  readonly minCredits: number;                                                       // 30: refuse below
  readonly confirmBelow: number;                                                     // 60: second confirmation below
}

/** The lead copies "credits used" from Netlify's usage page. Integer 0–monthlyCredits, else 400 invalid_request. */
export interface BudgetUpdate {
  readonly creditsUsed: number;
}

// ─── Proposals ──────────────────────────────────────────────────────────────
// GET  /api/proposals/{id}          → 200 Proposal
// POST /api/proposals/{id}/approve  → 200 ApproveResult   (body ApproveRequest)
// POST /api/proposals/{id}/reject   → 200 RejectResult    (empty body)

export type FileAction = "create" | "update" | "delete";

/** What an agent proposes through the `propose_change` tool (doc 04 §3.2). Delete carries no content. */
export type ProposedFile =
  | { readonly path: string; readonly action: "create" | "update"; readonly content: string }
  | { readonly path: string; readonly action: "delete" };

export interface ProposedChange {
  readonly summary: string;
  readonly files: readonly ProposedFile[];  // 1–10 files, ≤ 200 KB each, allow-listed paths (doc 04 §5.4)
}

/** A file as the review screen shows it: the old content at baseSha travels with it, so the UI can draw the diff. */
export type ProposalFile =
  | { readonly path: string; readonly action: "create"; readonly content: string }
  | { readonly path: string; readonly action: "update"; readonly content: string; readonly oldContent: string }
  | { readonly path: string; readonly action: "delete"; readonly oldContent: string };

export type ProposalStatus = "pending" | "approving" | "approved" | "rejected" | "stale" | "committed" | "failed";

/**
 * Red flags (doc 04 §5.4): shown with a "touches sensitive APIs" badge and named in the Approve confirmation,
 * never blocking. Ward owns the rules (_lib/allowlist.ts, console rules §3); this list matches them.
 */
export type RedFlagKind =
  | "storage"        // localStorage, sessionStorage, IndexedDB, cookies
  | "supabase"       // the word "supabase"
  | "navigation"     // location changes, window.open, sendBeacon
  | "dynamic_code"   // eval, new Function
  | "new_script"     // new <script>, <iframe> or worker
  | "external_host"  // absolute URL to a host other than Open-Meteo or NWS
  | "safety_copy"    // touches safety wording (D-002: never "safe to swim"); Ward's allowlist.ts
  | "runs_locally";  // runs outside a page view (console rules §2.1): every tests/** file, Node or runtime APIs
                     // (node:, child_process, require(, process.*) and persistent registrations (pushManager, periodicSync, …)

export interface RedFlag {
  readonly path: string;
  readonly kind: RedFlagKind;
}

export interface Proposal {
  readonly id: string;
  readonly jobId: string;
  readonly agentId: string;
  readonly summary: string;
  readonly baseSha: string;                 // main HEAD when the job started
  readonly files: readonly ProposalFile[];
  readonly diffHash: string;                // lowercase hex SHA-256, recipe in console rules §1.3
  readonly redFlags: readonly RedFlag[];
  readonly status: ProposalStatus;
  readonly createdAt: string;               // ISO 8601 UTC
  readonly commitSha: string | null;        // set when status is "committed"
  readonly commitUrl: string | null;        // https://github.com/<owner>/<repo>/commit/<sha>
}

/** Approve sends back the diffHash the review screen showed; the server recomputes and compares (#10). */
export interface ApproveRequest {
  readonly diffHash: string;
}

export interface ApproveResult {
  readonly status: "committed";
  readonly commitSha: string;
  readonly commitUrl: string;
}

export interface RejectResult {
  readonly status: "rejected";
}
