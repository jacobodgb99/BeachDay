// The console's own /api/* Functions, mocked at the network layer so the console UI runs with no Claude, no GitHub, no Blobs
// and no secrets. Shapes come from src/types/console.ts (the contract); the guard behaviour from doc 04 section 5.2 and doc 05 AUTH-API.
// The mock behaves like the guard in one useful way: a request without `Authorization: Bearer <jwt>` gets 401 no_token, a request with an
// `x-job-mac` header or a cookie-only credential is refused, so a UI that forgets the header or sends a cookie fails loudly.
// Limits: Playwright's route.fulfill answers with the whole body at once, so SSE frames arrive together (the reader and the rendered
// result are tested, the incremental timing is not).
import { createHash } from "node:crypto";
import type { BrowserContext } from "@playwright/test";
import type {
  AgentSummary, ApiErrorCode, ApproveResult, BudgetState, BudgetStatus, ChatStreamErrorCode, JobState, JobStatus, Proposal, ProposalFile, RedFlag,
} from "../../../src/types/console.ts";
import { API_ERROR_STATUS } from "../../../src/types/console.ts";

export { API_ERROR_STATUS };
export type { ApiErrorCode };

export const REPO_URL = "https://github.com/example-owner/beach-day";
export const COMMIT_SHA = "0123456789abcdef0123456789abcdef01234567";

export const AGENTS: readonly AgentSummary[] = [
  {
    id: "open-meteo-integration-expert", name: "open-meteo-integration-expert", persona: "Isobel", description: "Open-Meteo forecast and marine integration, and the beach-day score.",
    model: "sonnet", modelId: "claude-sonnet-5-5", effort: null, personality: "Careful with units; cites the docs for every number.", skills: ["open-meteo-apis", "beach-day-scoring"],
    knowledge: [{ path: "knowledge/open-meteo-integration-expert/docs/forecast-api.md", title: "Forecast API" }],
  },
  {
    id: "software-architect", name: "software-architect", persona: "Ellis", description: "Overall design, contracts and decision records.",
    model: "opus", modelId: "claude-opus-5-5", effort: "high", personality: "Draws the smallest design that works.", skills: ["typescript-web-platform"],
    knowledge: [],
  },
  {
    id: "qa-engineer", name: "qa-engineer", persona: "Tess", description: "Test suites, accessibility and security tests, release sign-off.",
    model: "sonnet", modelId: "claude-sonnet-5-5", effort: null, personality: "Cheerfully relentless tester.", skills: ["test-automation"],
    knowledge: [{ path: "knowledge/qa-engineer/docs/vitest-unit-and-mocking.md", title: "Vitest" }],
  },
];

export type ApproveStep = "ok" | ApiErrorCode;

export interface ConsoleBehaviour {
  /** Applied to every route before anything else (the guard): "ok", or the refusal every route returns. "down" = network failure. */
  gate: "ok" | "no_token" | "invalid_token" | "not_super_admin" | "auth_unavailable" | "misconfigured" | "down";
  /** GET /api/agents beyond the gate. */
  agents: "ok" | ApiErrorCode;
  /** POST /api/chat: "ok" streams `chatReply`; a ChatStreamErrorCode is an in-stream error frame; an ApiErrorCode is a refusal before the stream. */
  chat: "ok" | ChatStreamErrorCode | ApiErrorCode | "down";
  chatReply: string[];
  /** POST /api/jobs: 202, or a refusal. */
  jobCreate: "ok" | ApiErrorCode;
  /** The states GET /api/jobs/{id} walks through, one per poll; the last one repeats. */
  jobScript: JobState[];
  /** Proposal the finished job produced. */
  proposal: "plain" | "redFlag";
  /** POST /api/proposals/{id}/approve answers, one per call; the last one repeats. ["reauth_required", "ok"] = refuse once, then commit. */
  approve: ApproveStep[];
  reject: "ok" | ApiErrorCode;
  /** GET/POST /api/budget (the credit estimate behind Approve check #8, D-004): the state it reports, or a refusal. */
  budget: BudgetState | ApiErrorCode;
}

export const consoleDefaults = (): ConsoleBehaviour => ({
  gate: "ok", agents: "ok", chat: "ok", chatReply: ["Hello from ", "the agent. ", "Ask me to start a change job."],
  jobCreate: "ok", jobScript: ["running", "done"], proposal: "plain", approve: ["ok"], reject: "ok", budget: "ok",
});

export interface ApiCall { method: string; path: string; search: string; headers: Record<string, string>; body: unknown }

export interface ConsoleApiMock {
  readonly behave: ConsoleBehaviour;
  /** Every /api/* request, in order. */
  readonly calls: ApiCall[];
  /** /api/* requests nobody mocked (a new route, or a typo): must stay empty. */
  readonly unmocked: string[];
  readonly approveCalls: () => ApiCall[];
  /** The proposal as the review screen should show it. */
  proposal(): Proposal;
  /** The commit SHA served at /version.json once Approve succeeded ("local" before). */
  liveCommit(): string;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

const FILES: readonly ProposalFile[] = [
  { path: "src/ui/tokens.css", action: "update", oldContent: ":root {\n  --sand: #f4e3b2;\n}\n", content: ":root {\n  --sand: #f2dfa8;\n}\n" },
  { path: "docs/design/visual/notes.md", action: "create", content: "# Notes\n\nSand is a little warmer.\n" },
];

export function installConsoleApi(context: BrowserContext): Promise<ConsoleApiMock> {
  return (async () => {
    const behave = consoleDefaults();
    const calls: ApiCall[] = [];
    const unmocked: string[] = [];
    let polls = 0;
    let approves = 0;
    let committed = false;
    let rejected = false;
    let baseline: number | null = null;

    const proposal = (): Proposal => {
      const redFlags: RedFlag[] = behave.proposal === "redFlag" ? [{ path: "src/ui/tokens.css", kind: "storage" }] : [];
      const files = behave.proposal === "redFlag"
        ? [{ path: "src/ui/tokens.css", action: "update", oldContent: "a\n", content: "localStorage.setItem('x','1');\n" } as ProposalFile, FILES[1]!]
        : [...FILES];
      return {
        id: "prop-1", jobId: "job-1", agentId: "open-meteo-integration-expert", summary: "Warm up the sand colour", baseSha: "b".repeat(40), files,
        // A stand-in hash: the mock only needs the UI to send back exactly what it was shown (AUTH-APR-18). The real recipe is console rules 1.3.
        diffHash: sha256(JSON.stringify(files)), redFlags,
        status: committed ? "committed" : rejected ? "rejected" : "pending", createdAt: "2026-12-15T14:00:00Z",
        commitSha: committed ? COMMIT_SHA : null, commitUrl: committed ? `${REPO_URL}/commit/${COMMIT_SHA}` : null,
      };
    };

    await context.route((u) => u.pathname.startsWith("/api/") && u.hostname === "127.0.0.1", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const headers = req.headers();
      let body: unknown = null;
      try { body = req.postData() ? JSON.parse(req.postData()!) : null; } catch { body = req.postData(); }
      calls.push({ method: req.method(), path: url.pathname, search: url.search, headers, body });

      const refuse = (code: ApiErrorCode) =>
        route.fulfill({ status: API_ERROR_STATUS[code], headers: { "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify({ error: code }) });
      const ok = (status: number, data: unknown) =>
        route.fulfill({ status, headers: { "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify(data) });

      // The guard (doc 04 section 5.2): header shape first, then the gate the test chose.
      if (headers["x-job-mac"] !== undefined) return refuse("job_mac_not_accepted");
      if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(headers.authorization ?? "")) return refuse("no_token"); // a cookie is never a credential
      if (behave.gate === "down") return route.abort("connectionrefused");
      if (behave.gate !== "ok") return refuse(behave.gate);

      const path = url.pathname;
      if ((req.method() === "GET" || req.method() === "POST") && path === "/api/budget") {
        if (!["ok", "confirm", "refuse", "unknown"].includes(behave.budget)) return refuse(behave.budget as ApiErrorCode);
        const state = behave.budget as BudgetState;
        if (req.method() === "POST") {
          const used = (body as { creditsUsed?: unknown } | null)?.creditsUsed;
          if (typeof used !== "number" || !Number.isInteger(used) || used < 0 || used > 300) return refuse("invalid_request");
          baseline = used;
        }
        const left = state === "unknown" ? null : state === "confirm" ? 45 : state === "refuse" ? 20 : 240;
        const status: BudgetStatus = {
          monthlyCredits: 300, minCredits: 30, confirmBelow: 60, state,
          baseline: state === "unknown" ? null : { creditsUsed: baseline ?? 300 - (left ?? 0), setAt: "2026-12-14T12:00:00Z" },
          baselineExpiresAt: state === "unknown" ? null : "2027-01-14T12:00:00Z", commitsSince: 1, jobsSince: 2, estimateLeft: left,
        };
        return ok(200, status);
      }
      if (req.method() === "GET" && path === "/api/agents") {
        return behave.agents === "ok" ? ok(200, AGENTS) : refuse(behave.agents);
      }
      if (req.method() === "POST" && path === "/api/chat") {
        if (behave.chat === "down") return route.abort("connectionrefused");
        if (behave.chat !== "ok" && behave.chat !== "agent_busy" && behave.chat !== "agent_failed") return refuse(behave.chat);
        const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
        let sse = ": keep-alive\n\n"; // comment lines are ignored by the reader
        for (const text of behave.chatReply) sse += frame("delta", { text });
        sse += behave.chat === "ok" ? frame("done", { conversationId: "conv-1", stopReason: "end_turn" }) : frame("error", { error: behave.chat });
        return route.fulfill({ status: 200, headers: { "content-type": "text/event-stream", "cache-control": "no-store" }, body: sse });
      }
      if (req.method() === "POST" && path === "/api/jobs") {
        if (behave.jobCreate !== "ok") return refuse(behave.jobCreate);
        polls = 0;
        return ok(202, { jobId: "job-1" });
      }
      if (req.method() === "GET" && /^\/api\/jobs\/[\w-]+$/.test(path)) {
        const state = behave.jobScript[Math.min(polls++, behave.jobScript.length - 1)] ?? "done";
        const status: JobStatus = {
          jobId: path.split("/").pop()!, agentId: "open-meteo-integration-expert", state, createdAt: "2026-12-15T14:00:00Z", updatedAt: "2026-12-15T14:00:05Z",
          events: [{ at: "2026-12-15T14:00:02Z", text: "read src/ui/tokens.css" }],
          proposalId: state === "done" ? "prop-1" : null, error: state === "failed" ? "agent_failed" : null,
        };
        return ok(200, status);
      }
      if (req.method() === "GET" && path === "/api/proposals/prop-1") return ok(200, proposal());
      if (req.method() === "POST" && path === "/api/proposals/prop-1/reject") {
        if (behave.reject !== "ok") return refuse(behave.reject);
        rejected = true;
        return ok(200, { status: "rejected" });
      }
      if (req.method() === "POST" && path === "/api/proposals/prop-1/approve") {
        const step = behave.approve[Math.min(approves++, behave.approve.length - 1)] ?? "ok";
        if (step !== "ok") return refuse(step);
        committed = true;
        const result: ApproveResult = { status: "committed", commitSha: COMMIT_SHA, commitUrl: `${REPO_URL}/commit/${COMMIT_SHA}` };
        return ok(200, result);
      }
      unmocked.push(`${req.method()} ${path}`);
      return refuse("not_found");
    });

    // "Live" check: after Approve the console polls /version.json until it equals the commit (doc 04 section 4, step 5).
    await context.route((u) => u.pathname === "/version.json" && u.hostname === "127.0.0.1", (route) =>
      route.fulfill({ contentType: "application/json", headers: { "cache-control": "no-store" }, body: JSON.stringify({ commit: committed ? COMMIT_SHA : "local", shortCommit: committed ? COMMIT_SHA.slice(0, 7) : "local" }) }));

    return { behave, calls, unmocked, approveCalls: () => calls.filter((c) => c.method === "POST" && /\/approve$/.test(c.path)), proposal, liveCommit: () => (committed ? COMMIT_SHA : "local") };
  })();
}
