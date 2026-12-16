// Approve end to end against an in-memory GitHub Git Data API (doc 04 §4, console rules §1, doc 05 AUTH-APR).
// Proposal made by a real job run (agent-run + scripted Claude), then POST /api/proposals/{id}/approve:
// one atomic fast-forward commit on main, staleness → proposal_stale, double approve commits once,
// refusals at #8–#11 write nothing and leave the proposal pending. Before the claim GitHub sees exactly one READ: #8 counts
// the commits on main since the credit baseline (review F-02). Nothing else, and never a write.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import budget from "../../../netlify/functions/budget.mts";
import proposals from "../../../netlify/functions/proposals.mts";
import { store } from "../../../netlify/functions/_lib/blobs.ts";
import { diffHash } from "../../../netlify/functions/_lib/proposals.ts";
import { body, ctx, leadToken, request, rig, startBlobs, stopBlobs, type Rig } from "./harness.ts";
import { NEW_SAFETY, runJobToProposal, SCRIPT } from "./flow.ts";

let r: Rig;
beforeAll(startBlobs);
afterAll(stopBlobs);
afterEach(async () => { await r?.close(); });

async function setCreditsUsed(n: number) {
  const res = await budget(request("/api/budget", { method: "POST", token: await leadToken(r), body: { creditsUsed: n } }), ctx());
  return body(res);
}
const getProposal = async (id: string) => body(await proposals(request(`/api/proposals/${id}`, { token: await leadToken(r) }), ctx({ id })));
const approve = async (id: string, hash: string) =>
  proposals(request(`/api/proposals/${id}/approve`, { method: "POST", token: await leadToken(r), body: { diffHash: hash } }), ctx({ id, action: "approve" }));
/** GitHub calls made after the job (the job itself only reads). */
const writesAndApproveReads = (from: number) => r.gh.state.log.slice(from);
/** The one read #8 makes (F-02): commits on main since the baseline. */
const isCreditRead = (line: string) => line.startsWith("GET /commits?sha=main&since=");
/** Every GitHub call after `from` except #8's credit read: must be empty for refusals before the claim. */
const beyondCreditRead = (from: number) => writesAndApproveReads(from).filter((l) => !isCreditRead(l));

async function ready() {
  r = await rig({ script: SCRIPT() });
  const { proposalId } = await runJobToProposal(r);
  const p = await getProposal(proposalId);
  r.clock.ms += 1000;                                         // the lead reviews after the job
  return { id: proposalId as string, hash: p.diffHash as string, ghBefore: r.gh.state.log.length };
}

describe("POST /api/proposals/{id}/approve", () => {
  it("#8: unknown credit estimate (no baseline) → 409 credit_budget_low, proposal stays pending, no GitHub call", async () => {
    const { id, hash, ghBefore } = await ready();
    expect((await body(await budget(request("/api/budget", { token: await leadToken(r) }), ctx()))).state).toBe("unknown");
    const res = await approve(id, hash);
    expect(res.status).toBe(409);
    expect(await body(res)).toEqual({ error: "credit_budget_low" });
    expect((await getProposal(id)).status).toBe("pending");
    expect(writesAndApproveReads(ghBefore)).toEqual([]);
  });

  it("#8: below 30 credits → refused; a baseline older than 7 days counts as unknown", async () => {
    const { id, hash } = await ready();
    expect((await setCreditsUsed(275)).state).toBe("refuse");
    expect((await approve(id, hash)).status).toBe(409);
    await setCreditsUsed(10);
    r.clock.ms += 8 * 86_400_000;
    expect((await approve(id, hash)).status).toBe(409);
  });

  it("after the lead sets the baseline: ONE fast-forward commit on main with every file, then committed", async () => {
    const { id, hash, ghBefore } = await ready();
    const before = await setCreditsUsed(45);
    expect(before).toMatchObject({ state: "ok", estimateLeft: 300 - 45, jobsSince: 0 });   // the job ran before the baseline: already in it
    const res = await approve(id, hash);
    expect(res.status).toBe(200);
    const result = await body(res);
    expect(result).toEqual({ status: "committed", commitSha: r.gh.state.main, commitUrl: `https://github.com/o/r/commit/${r.gh.state.main}` });
    expect(r.gh.consoleCommits()).toHaveLength(1);
    const [, commit] = r.gh.consoleCommits()[0]!;
    expect(commit.parents).toEqual([r.gh.c0]);
    expect(commit.message).toMatch(/^agent\(frontend-engineer\): Clearer safety line\n\nProposal: p_[0-9a-f]{32}\nApproved-via: Beach Day Agent Console$/);
    expect(commit.message).not.toMatch(/\[skip/);
    expect(r.gh.files()["src/ui/strings.ts"]).toBe(NEW_SAFETY);
    expect(r.gh.files()["README.md"]).toBe("# Beach Day\n");
    expect(writesAndApproveReads(ghBefore).filter(isCreditRead)).toHaveLength(1);
    expect(isCreditRead(writesAndApproveReads(ghBefore)[0]!)).toBe(true);           // #8 comes first
    expect(beyondCreditRead(ghBefore)).toEqual([
      "GET /git/ref/heads/main", "GET /git/commits/" + r.gh.c0, `GET /git/trees/${r.gh.commits.get(r.gh.c0)!.tree}?recursive=1`, "POST /git/trees", "POST /git/commits", "PATCH /git/refs/heads/main",
    ]);
    expect(r.gh.state.maxInFlight).toBe(1);                                          // serial
    expect(r.gh.state.tokens.slice(ghBefore).every((t) => t === "Bearer test-pat")).toBe(true);   // the write token, only here
    expect(await getProposal(id)).toMatchObject({ status: "committed", commitSha: result.commitSha });
    expect((await setCreditsUsed(45)).estimateLeft).toBe(300 - 45);                // fresh baseline: nothing since
    // The ledger counts the commit for a baseline set before it.
  });

  it("the ledger subtracts 15 per approved commit made after the baseline", async () => {
    const { id, hash } = await ready();
    await setCreditsUsed(45);
    r.clock.ms += 1000;
    expect((await approve(id, hash)).status).toBe(200);
    const after = await body(await budget(request("/api/budget", { token: await leadToken(r) }), ctx()));
    expect(after).toMatchObject({ commitsSince: 1, estimateLeft: 300 - 45 - 15 });
  });

  it("double approve: the second gets 409 not_pending and main has exactly one console commit", async () => {
    const { id, hash } = await ready();
    await setCreditsUsed(0);
    expect((await approve(id, hash)).status).toBe(200);
    const second = await approve(id, hash);
    expect(second.status).toBe(409);
    expect(await body(second)).toEqual({ error: "not_pending" });
    expect(r.gh.consoleCommits()).toHaveLength(1);
  });

  // The local BlobsServer doesn't serialise conditional writes (knowledge/netlify-engineer/examples/03), so both claims
  // may win here; the fast-forward-only ref update plus the staleness re-check still let exactly one commit land.
  it("two concurrent approves: exactly one commit lands on main (claim + fast-forward + staleness)", async () => {
    const { id, hash } = await ready();
    await setCreditsUsed(0);
    const [a, b] = await Promise.all([approve(id, hash), approve(id, hash)]);
    expect([a.status, b.status].filter((s) => s === 200)).toHaveLength(1);
    expect(r.gh.consoleCommits()).toHaveLength(1);
    expect(r.gh.files()["src/ui/strings.ts"]).toBe(NEW_SAFETY);
  });

  it("staleness: main changed a proposed path since baseSha → 409 proposal_stale, status stale, main untouched", async () => {
    const { id, hash } = await ready();
    await setCreditsUsed(0);
    const human = r.gh.push({ "src/ui/strings.ts": "human edit\n" });
    const res = await approve(id, hash);
    expect(res.status).toBe(409);
    expect(await body(res)).toEqual({ error: "proposal_stale" });
    expect(r.gh.state.main).toBe(human);
    expect(r.gh.consoleCommits()).toHaveLength(0);
    expect((await getProposal(id)).status).toBe("stale");
  });

  it("main moved on other paths only → the commit goes on top of the new head", async () => {
    const { id, hash } = await ready();
    await setCreditsUsed(0);
    const human = r.gh.push({ "docs/notes.md": "hi\n" });
    expect((await approve(id, hash)).status).toBe(200);
    expect(r.gh.consoleCommits()[0]![1].parents).toEqual([human]);
    expect(r.gh.files()["docs/notes.md"]).toBe("hi\n");
  });

  it("#10: a different diffHash → 409 proposal_changed, stays pending, no GitHub call", async () => {
    const { id, ghBefore } = await ready();
    await setCreditsUsed(0);
    for (const h of ["f".repeat(64), "short", ""]) {
      const res = await approve(id, h);
      expect(res.status).toBe(409);
      expect(await body(res)).toEqual({ error: "proposal_changed" });
    }
    expect((await getProposal(id)).status).toBe("pending");
    expect(beyondCreditRead(ghBefore)).toEqual([]);
  });

  it("#11: a proposal tampered with in Blobs (denied path, valid hash) → 422 proposal_invalid, stays pending, no GitHub call", async () => {
    const { id, ghBefore } = await ready();
    await setCreditsUsed(0);
    const s = store("proposals");
    const stored = (await s.get(id, { type: "json" })) as any;
    for (const path of ["netlify/functions/x.mts", "../etc/passwd", ".github/workflows/a.yml", "package.json", "public/sw.js", "src/auth/client.ts"]) {
      const tampered = { ...stored, files: [{ path, action: "create", content: "x" }] };
      await s.setJSON(id, tampered);
      r.clock.ms += 300_000;                                   // stay under the app limit of 5 approves per 5 min
      const res = await approve(id, diffHash(tampered));
      expect(res.status, path).toBe(422);
      expect(await body(res)).toEqual({ error: "proposal_invalid" });
    }
    const secret = { ...stored, files: [{ path: "src/x.ts", action: "create", content: "const k = 'sk-ant-api03-Ab1Ab1Ab1Ab1Ab1Ab1Ab1Ab1Ab1Ab1Ab1Ab1Ab1Ab1';" }] };
    await s.setJSON(id, secret);
    expect((await approve(id, diffHash(secret))).status).toBe(422);
    expect((await getProposal(id)).status).toBe("pending");
    expect(beyondCreditRead(ghBefore)).toEqual([]);
  });

  it("defence in depth: a path that is an existing folder, or sits under an existing file, → 422 proposal_invalid, no tree written", async () => {
    const { id } = await ready();
    await setCreditsUsed(0);
    const s = store("proposals");
    const stored = (await s.get(id, { type: "json" })) as any;
    for (const path of ["src/ui", "src/ui/strings.ts/extra.ts"]) {     // src/ui is a folder in the base tree; strings.ts is a file
      const tampered = { ...stored, status: "pending", files: [{ path, action: "create", content: "x\n" }] };
      await s.setJSON(id, tampered);
      r.clock.ms += 300_000;
      const before = r.gh.state.log.length;
      const res = await approve(id, diffHash(tampered));
      expect(res.status, path).toBe(422);
      expect(await body(res)).toEqual({ error: "proposal_invalid" });
      expect(r.gh.state.log.slice(before).filter((l) => !l.startsWith("GET ")), path).toEqual([]);
      expect(["failed", "pending"]).toContain((await getProposal(id)).status);   // pending if the allow-list already refuses it (#11)
    }
    expect(r.gh.consoleCommits()).toHaveLength(0);
  });

  it("a truncated base-tree listing can't be checked → refused (fail closed), nothing written", async () => {
    const { id, hash } = await ready();
    await setCreditsUsed(0);
    r.gh.state.treeTruncated = true;
    const res = await approve(id, hash);
    expect(await body(res)).toEqual({ error: "proposal_invalid" });
    expect(r.gh.state.log.filter((l) => !l.startsWith("GET "))).toEqual([]);
    expect(r.gh.consoleCommits()).toHaveLength(0);
  });

  it("POST /api/budget needs the approve-level guard: a sign-in older than 600 s → 401 reauth_required, baseline unchanged", async () => {
    r = await rig();
    const nowS = Math.floor(r.clock.ms / 1000);
    const stale = await leadToken(r, { amr: [{ method: "password", timestamp: nowS - 601 }] });
    const res = await budget(request("/api/budget", { method: "POST", token: stale, body: { creditsUsed: 0 } }), ctx());
    expect(res.status).toBe(401);
    expect(await body(res)).toEqual({ error: "reauth_required" });
    expect((await body(await budget(request("/api/budget", { token: stale }), ctx()))).state).toBe("unknown");   // GET stays standard
    expect((await budget(request("/api/budget", { method: "POST", token: await leadToken(r), body: { creditsUsed: 0 } }), ctx({}, "deploy-preview"))).status).toBe(403);
  });

  it("GitHub fails after the claim → 502 commit_failed, status failed (main re-read first)", async () => {
    const { id, hash } = await ready();
    await setCreditsUsed(0);
    r.gh.state.failNext.set("POST /git/trees", 500);
    const res = await approve(id, hash);
    expect(res.status).toBe(502);
    expect(await body(res)).toEqual({ error: "commit_failed" });
    expect((await getProposal(id)).status).toBe("failed");
    expect(r.gh.state.log).toContain("GET /commits?sha=main&per_page=30");
  });

  it("the ref update lands but GitHub answers 502 → found on main, reported committed (not failed)", async () => {
    const { id, hash } = await ready();
    await setCreditsUsed(0);
    r.gh.state.patchLandsThenFails = true;
    const res = await approve(id, hash);
    expect(res.status).toBe(200);
    expect((await body(res)).commitSha).toBe(r.gh.state.main);
    expect((await getProposal(id)).status).toBe("committed");
    expect(r.gh.consoleCommits()).toHaveLength(1);
  });

  it("reject: pending → rejected; then approve → 409 not_pending", async () => {
    const { id, hash } = await ready();
    await setCreditsUsed(0);
    const res = await proposals(request(`/api/proposals/${id}/reject`, { method: "POST", token: await leadToken(r) }), ctx({ id, action: "reject" }));
    expect(await body(res)).toEqual({ status: "rejected" });
    expect((await approve(id, hash)).status).toBe(409);
    expect(r.gh.consoleCommits()).toHaveLength(0);
  });

  it("approve is POST only; GET on the approve path → 405 before anything else", async () => {
    const { id } = await ready();
    const res = await proposals(request(`/api/proposals/${id}/approve`, { token: await leadToken(r) }), ctx({ id, action: "approve" }));
    expect(res.status).toBe(405);
  });

  it("GITHUB_TOKEN missing → 500 misconfigured before any claim", async () => {
    const { id, hash } = await ready();
    await setCreditsUsed(0);
    r.env.GITHUB_TOKEN = undefined;
    expect((await approve(id, hash)).status).toBe(500);
    expect((await getProposal(id)).status).toBe("pending");
  });
  // ─── Review F-02: deploys from plain git pushes count against the credit budget ───

  it("F-02: two git pushes after the baseline → estimate − 30 at #8, so 255 used is refused (ledger alone would say 45)", async () => {
    const { id, hash, ghBefore } = await ready();
    r.gh.push({ "docs/before.md": "before the baseline\n" });    // before the baseline: already in the lead's number
    r.clock.ms += 1000;
    expect((await setCreditsUsed(255)).estimateLeft).toBe(45);    // GET/POST /api/budget hold no GitHub token: ledger only
    r.clock.ms += 1000;
    r.gh.push({ "docs/a.md": "a\n" });
    r.gh.push({ "docs/b.md": "b\n" });
    const res = await approve(id, hash);
    expect(res.status).toBe(409);
    expect(await body(res)).toEqual({ error: "credit_budget_low" });   // 300 − 255 − 2 × 15 = 15 < 30
    expect(writesAndApproveReads(ghBefore).filter(isCreditRead)).toHaveLength(1);
    expect(beyondCreditRead(ghBefore)).toEqual([]);
    expect((await getProposal(id)).status).toBe("pending");
  });

  it("F-02: with room left, the same two pushes still approve; a console commit is never counted twice", async () => {
    const { id, hash } = await ready();
    await setCreditsUsed(200);
    r.clock.ms += 1000;
    r.gh.push({ "docs/a.md": "a\n" });
    r.gh.push({ "docs/b.md": "b\n" });
    expect((await approve(id, hash)).status).toBe(200);              // 300 − 200 − 30 = 70
    const { creditEstimate } = await import("../../../netlify/functions/_lib/credits.ts");
    const { countMainCommitsSince, ghConfig } = await import("../../../netlify/functions/_lib/github.ts");
    const gh = ghConfig("test-pat")!;
    expect(await creditEstimate((since) => countMainCommitsSince(gh, since))).toBe(300 - 200 - 3 * 15);  // 2 pushes + 1 console commit
  });

  it("F-02: the commit count fails → unknown → 409 credit_budget_low, nothing written", async () => {
    const { id, hash, ghBefore } = await ready();
    await setCreditsUsed(0);
    r.gh.state.failCommitList = true;
    const res = await approve(id, hash);
    expect(res.status).toBe(409);
    expect(await body(res)).toEqual({ error: "credit_budget_low" });
    expect(beyondCreditRead(ghBefore)).toEqual([]);
    expect((await getProposal(id)).status).toBe("pending");
  });

  // ─── AUTH-APR-07: below 30, and every unknown form, fails closed; exactly 30 passes #8 ───

  it("AUTH-APR-07: estimate 29 → 409; exactly 30 → passes #8 and commits", async () => {
    const { id, hash } = await ready();
    expect((await setCreditsUsed(271)).estimateLeft).toBe(29);
    expect(await body(await approve(id, hash))).toEqual({ error: "credit_budget_low" });
    expect((await setCreditsUsed(270)).estimateLeft).toBe(30);
    expect((await approve(id, hash)).status).toBe(200);
  });

  it("AUTH-APR-07: an unknown estimate (baseline missing, null, NaN-like, a string, a fraction, a future date) → 409 credit_budget_low, zero GitHub calls", async () => {
    const { id, hash, ghBefore } = await ready();
    const counters = store("counters");
    const at = new Date(r.clock.ms).toISOString();
    const bad: unknown[] = [
      null,
      { creditsUsed: null, setAt: at, setBy: "x" },
      { creditsUsed: "10", setAt: at, setBy: "x" },
      { creditsUsed: 1.5, setAt: at, setBy: "x" },
      { setAt: at, setBy: "x" },
      { creditsUsed: 10, setAt: "not a date", setBy: "x" },
      { creditsUsed: 10, setAt: new Date(r.clock.ms + 86_400_000).toISOString(), setBy: "x" },
    ];
    for (const value of bad) {
      if (value === null) await counters.delete("credits/baseline");
      else await counters.setJSON("credits/baseline", value);
      r.clock.ms += 300_000;                                   // stay under the app limit of 5 approves per 5 min
      const res = await approve(id, hash);
      expect(res.status, JSON.stringify(value)).toBe(409);
      expect(await body(res)).toEqual({ error: "credit_budget_low" });
    }
    expect(writesAndApproveReads(ghBefore)).toEqual([]);          // unknown never even asks GitHub
    expect((await getProposal(id)).status).toBe("pending");
  });

  // ─── AUTH-APR-13: upstream text and tokens never reach the response or the logs ───

  it("AUTH-APR-13: a GitHub error after the claim → body exactly {error: commit_failed}; no upstream text, token or PAT in body or logs", async () => {
    const { id, hash } = await ready();
    await setCreditsUsed(0);
    const token = await leadToken(r);
    r.gh.state.failMessage = "Upstream boom: Bad credentials for ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    r.gh.state.failNext.set("POST /git/trees", 500);
    const lines: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(" ")); });
    const errSpy = vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(" ")); });
    try {
      const res = await proposals(request(`/api/proposals/${id}/approve`, { method: "POST", token, body: { diffHash: hash } }), ctx({ id, action: "approve" }));
      expect(res.status).toBe(502);
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({ error: "commit_failed" });
      for (const bad of ["Upstream boom", "ghp_", "Bad credentials", "test-pat", token]) {
        expect(text).not.toContain(bad);
        expect(lines.join("\n"), bad.slice(0, 20)).not.toContain(bad);
      }
      expect(lines.length).toBeGreaterThan(0);                  // it did log, by code
    } finally {
      spy.mockRestore();
      errSpy.mockRestore();
    }
  });

  it("AUTH-APR-13: the Auth server errors at #7 → 503 auth_unavailable; its text and the token appear nowhere", async () => {
    const { id, hash } = await ready();
    await setCreditsUsed(0);
    const token = await leadToken(r);
    r.sb.modes.user = 500;
    const lines: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(" ")); });
    const errSpy = vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(" ")); });
    try {
      const res = await proposals(request(`/api/proposals/${id}/approve`, { method: "POST", token, body: { diffHash: hash } }), ctx({ id, action: "approve" }));
      expect(res.status).toBe(503);
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({ error: "auth_unavailable" });
      for (const bad of ["fake_error", token, token.split(".")[1]!]) {
        expect(text).not.toContain(bad);
        expect(lines.join("\n")).not.toContain(bad);
      }
    } finally {
      spy.mockRestore();
      errSpy.mockRestore();
    }
  });
});
