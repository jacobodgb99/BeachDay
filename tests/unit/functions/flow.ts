// Job-flow helpers shared by the Function tests: enqueue a job, deliver it to agent-run, run it to a proposal.
import agentRun from "../../../netlify/functions/agent-run-background.mts";
import jobs from "../../../netlify/functions/jobs.mts";
import { body, ctx, leadToken, request, type Rig, type ScriptedTurn } from "./harness.ts";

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

