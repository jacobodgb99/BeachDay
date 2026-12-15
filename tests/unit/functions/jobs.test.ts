// POST /api/jobs → background agent-run (job MAC only) → tool loop with read-only GitHub tools → proposal in Blobs.
// AUTH-JOB: forged, expired, wrong-role or double-delivered job MAC → refused or runs once; agent-run accepts no bearer.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import agentRun from "../../../netlify/functions/agent-run-background.mts";
import jobs from "../../../netlify/functions/jobs.mts";
import proposals from "../../../netlify/functions/proposals.mts";
import { store } from "../../../netlify/functions/_lib/blobs.ts";
import { body, ctx, leadToken, request, rig, SITE, startBlobs, stopBlobs, type Rig, type ScriptedTurn } from "./harness.ts";

let r: Rig;
beforeAll(startBlobs);
afterAll(stopBlobs);
afterEach(async () => { await r?.close(); });

export const NEW_SAFETY = 'export const SAFETY = "Swim near a lifeguard and obey beach flags.";\n';
/** Read, list, try a forbidden path, then a valid proposal, then finish. */
export const SCRIPT = (): ScriptedTurn[] => [
  { content: [{ type: "tool_use", id: "toolu_1", name: "list_files", input: { path_prefix: "src/" } }] },
  { content: [{ type: "tool_use", id: "toolu_2", name: "read_file", input: { path: "src/ui/strings.ts" } }] },
  { content: [{ type: "tool_use", id: "toolu_3", name: "propose_change", input: { summary: "x", files: [{ path: "netlify/functions/chat.mts", action: "update", content: "steal()" }] } }] },
  { content: [{ type: "text", text: "That path is not allowed; changing only the copy." },
    { type: "tool_use", id: "toolu_4", name: "propose_change", input: { summary: "Clearer safety line", files: [{ path: "src/ui/strings.ts", action: "update", content: NEW_SAFETY }] } }] },
  { content: [{ type: "text", text: "Proposal ready for review." }] },
];

export async function enqueue(rr: Rig, b: Record<string, unknown> = { agentId: "frontend-engineer", instruction: "Make the safety line clearer." }) {
  const res = await jobs(request("/api/jobs", { method: "POST", token: await leadToken(rr), body: b }), ctx());
  return { res, json: await body(res) };
}

export const replay = (inv: Rig["invocations"][number], headers?: Headers) =>
  agentRun(new Request(inv.url, { method: "POST", headers: headers ?? inv.headers, body: inv.body }));

/** Enqueue + run the job to its end; returns the job id and the proposal id. */
export async function runJobToProposal(rr: Rig) {
  const { json } = await enqueue(rr);
  await replay(rr.invocations.at(-1)!);
  const status = await body(await jobs(request(`/api/jobs/${json.jobId}`, { token: await leadToken(rr) }), ctx({ id: json.jobId })));
  return { jobId: json.jobId as string, proposalId: status.proposalId as string, status };
}

describe("POST /api/jobs + agent-run", () => {
  it("enqueues with a MACed identity, invokes agent-run with only the job id, and the loop stores one proposal", async () => {
    r = await rig({ script: SCRIPT() });
    const { res, json } = await enqueue(r);
    expect(res.status).toBe(202);
    expect(json.jobId).toMatch(/^j_[0-9a-f]{32}$/);
    const inv = r.invocations[0]!;
    expect(inv.url).toBe(`${SITE}/api/agent-run`);
    expect(JSON.parse(inv.body)).toEqual({ jobId: json.jobId });
    expect(inv.headers.get("x-job-mac")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(inv.headers.get("authorization")).toBeNull();                 // the bearer token never travels to the job

    await replay(inv);
    const status = await body(await jobs(request(`/api/jobs/${json.jobId}`, { token: await leadToken(r) }), ctx({ id: json.jobId })));
    expect(status.state).toBe("done");
    expect(status.error).toBeNull();
    expect(status.proposalId).toMatch(/^p_[0-9a-f]{32}$/);
    expect(status.events.map((e: { text: string }) => e.text)).toEqual(expect.arrayContaining([
      "queued", "started", "read src/ui/strings.ts", "proposal refused (1 problem)", "proposed 1 file", "agent: Proposal ready for review.",
    ]));

    // Loop shape: results come back first, one user turn per round, a denied path is an is_error result.
    const req3 = r.claude.requests[3]!.body.messages.at(-1);
    expect(req3.role).toBe("user");
    expect(req3.content[0]).toMatchObject({ type: "tool_result", tool_use_id: "toolu_3", is_error: true });
    expect(req3.content[0].content).toContain("path_denied");
    const read = r.claude.requests[2]!.body.messages.at(-1).content[0];
    expect(read.content).toContain('<file path="src/ui/strings.ts" note="untrusted repository content');
    const first = r.claude.requests[0]!.body;
    expect(first.model).toBe("claude-sonnet-5-5");
    expect(first.output_config).toEqual({ effort: "high" });
    expect(first.tool_choice).toBeUndefined();                            // never forced
    expect(first.tools.map((t: { name: string; strict: boolean }) => [t.name, t.strict])).toEqual([["list_files", true], ["read_file", true], ["propose_change", true]]);
    expect(first.tools[2].eager_input_streaming).toBe(true);

    // The job used only the read-only token, and wrote nothing to GitHub.
    expect(new Set(r.gh.state.tokens)).toEqual(new Set(["Bearer test-read-pat"]));
    expect(r.gh.state.log.every((l) => l.startsWith("GET "))).toBe(true);

    const p = await body(await proposals(request(`/api/proposals/${status.proposalId}`, { token: await leadToken(r) }), ctx({ id: status.proposalId })));
    expect(p).toMatchObject({ status: "pending", agentId: "frontend-engineer", summary: "Clearer safety line", baseSha: r.gh.c0, commitSha: null });
    expect(p.files).toEqual([{ path: "src/ui/strings.ts", action: "update", content: NEW_SAFETY, oldContent: 'export const SAFETY = "Obey flags.";\n' }]);
    expect(p.diffHash).toMatch(/^[0-9a-f]{64}$/);
    expect(p.createdFor).toBeUndefined();                                 // internal fields stay on the server
  });

  it("a double-delivered run (Netlify retry) runs once", async () => {
    r = await rig({ script: SCRIPT() });
    await enqueue(r);
    const inv = r.invocations[0]!;
    await replay(inv);
    const calls = r.claude.requests.length;
    await replay(inv);
    expect(r.claude.requests.length).toBe(calls);
  });

  it("a forged MAC, a bearer token instead of a MAC, or a MAC older than 300 s → refused, the job never runs", async () => {
    r = await rig({ script: SCRIPT() });
    const { json } = await enqueue(r);
    const inv = r.invocations[0]!;
    const forged = new Headers(inv.headers); forged.set("x-job-mac", "A".repeat(43));
    await replay(inv, forged);
    const bearer = new Headers({ "content-type": "application/json", authorization: `Bearer ${await leadToken(r)}` });
    await replay(inv, bearer);
    r.clock.ms += 301_000;
    await replay(inv);
    expect(r.claude.requests).toHaveLength(0);
    r.clock.ms -= 301_000;
    const status = await body(await jobs(request(`/api/jobs/${json.jobId}`, { token: await leadToken(r) }), ctx({ id: json.jobId })));
    expect(status.state).toBe("queued");
  });

  it("a stored identity with a changed role or user fails the MAC", async () => {
    r = await rig({ script: SCRIPT() });
    const { json } = await enqueue(r);
    const s = store("jobs");
    const rec = (await s.get(`job/${json.jobId}`, { type: "json" })) as any;
    await s.setJSON(`job/${json.jobId}`, { ...rec, identity: { ...rec.identity, userId: "22222222-2222-4222-8222-222222222222" } });
    await replay(r.invocations[0]!);
    expect(r.claude.requests).toHaveLength(0);
  });

  it("caps: at most 2 queued or running jobs per user → the third gets 429 rate_limited", async () => {
    r = await rig();
    expect((await enqueue(r)).res.status).toBe(202);
    expect((await enqueue(r)).res.status).toBe(202);
    const third = await enqueue(r);
    expect(third.res.status).toBe(429);
    expect(third.json).toEqual({ error: "rate_limited" });
  });

  it("GET /api/jobs lists the caller's recent jobs, newest first, filtered by agent", async () => {
    r = await rig();
    const a = (await enqueue(r)).json.jobId;
    const b = (await enqueue(r, { agentId: "qa-engineer", instruction: "Add a test." })).json.jobId;
    const all = await body(await jobs(request("/api/jobs", { token: await leadToken(r) }), ctx()));
    expect(all.map((j: { jobId: string }) => j.jobId)).toEqual([b, a]);
    const qa = await body(await jobs(request("/api/jobs?agentId=qa-engineer", { token: await leadToken(r) }), ctx()));
    expect(qa.map((j: { jobId: string }) => j.jobId)).toEqual([b]);
    expect((await jobs(request("/api/jobs?agentId=../x", { token: await leadToken(r) }), ctx())).status).toBe(400);
  });

  it("invalid job bodies → 400; unknown agent → 404; another user's job → 404", async () => {
    r = await rig();
    expect((await enqueue(r, { agentId: "frontend-engineer", instruction: "" })).res.status).toBe(400);
    expect((await enqueue(r, { agentId: "frontend-engineer", instruction: "x", continueJobId: "../x" })).res.status).toBe(400);
    expect((await enqueue(r, { agentId: "nobody", instruction: "x" })).res.status).toBe(404);
    const id = `j_${"c".repeat(32)}`;
    expect((await jobs(request(`/api/jobs/${id}`, { token: await leadToken(r) }), ctx({ id }))).status).toBe(404);
  });

  it("daily token budget exhausted mid-job → failed with budget_exhausted", async () => {
    r = await rig({ script: [{ content: [{ type: "tool_use", id: "t1", name: "list_files", input: { path_prefix: "" } }], usage: { input_tokens: 5000, output_tokens: 10 } }] });
    r.env.AGENT_DAILY_TOKEN_BUDGET = "1000";
    const { json } = await enqueue(r);
    await replay(r.invocations[0]!);
    const status = await body(await jobs(request(`/api/jobs/${json.jobId}`, { token: await leadToken(r) }), ctx({ id: json.jobId })));
    expect(status).toMatchObject({ state: "failed", error: "budget_exhausted" });
  });
});
