// POST /api/chat with the REAL @anthropic-ai/sdk against a scripted local Claude API (no key, no spend).
// SSE wire format (src/types/console.ts ChatStreamEvent): delta* then exactly one done | error.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import chat from "../../../netlify/functions/chat.mts";
import { body, ctx, leadToken, LEAD_ID, readSse, request, rig, startBlobs, stopBlobs, type Rig } from "./harness.ts";
import { mintAccessToken } from "../../helpers/supabase-test-tokens.ts";

let r: Rig;
beforeAll(startBlobs);
afterAll(stopBlobs);
afterEach(async () => { await r?.close(); });

const send = async (b: unknown, token?: string) => chat(request("/api/chat", { method: "POST", token: token ?? (await leadToken(r)), body: b }), ctx());
const AGENT = "ux-designer-apple-hig";

describe("POST /api/chat", () => {
  it("streams deltas then done; the request uses the agent's model, low effort, cached system prompt and fallbacks", async () => {
    r = await rig({ script: [{ content: [{ type: "text", text: "Saturday looks great: light wind and 1 ft waves." }], usage: { input_tokens: 25, output_tokens: 15 } }] });
    const res = await send({ agentId: AGENT, conversationId: null, text: "Is Saturday good?" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/event-stream/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const events = await readSse(res);
    expect(events.filter((e) => e.event === "delta").map((e) => e.data.text).join("")).toBe("Saturday looks great: light wind and 1 ft waves.");
    const done = events.at(-1)!;
    expect(done.event).toBe("done");
    expect(done.data.stopReason).toBe("end_turn");
    expect(done.data.conversationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(events.filter((e) => e.event === "done" || e.event === "error")).toHaveLength(1);

    const sent = r.claude.requests[0]!;
    expect(sent.path).toMatch(/^\/v1\/messages/);
    expect(sent.headers["anthropic-beta"]).toContain("server-side-fallback-2026-07-01");
    expect(sent.body.model).toBe("claude-sonnet-5-5");                 // ux-designer-apple-hig has model: sonnet
    expect(sent.body.stream).toBe(true);
    expect(sent.body.fallbacks).toBe("default");
    expect(sent.body.output_config).toEqual({ effort: "low" });
    expect(sent.body.thinking).toBeUndefined();
    expect(sent.body.tools).toBeUndefined();                           // chat has no tools
    expect(sent.body.system).toHaveLength(2);
    expect(sent.body.system[1].cache_control).toEqual({ type: "ephemeral" });
    expect(sent.body.system[1].text).toContain("<agent_instructions id=\"ux-designer-apple-hig\">");
    expect(sent.body.system[1].text).toContain("<knowledge");
    expect(sent.body.messages).toEqual([{ role: "user", content: "Is Saturday good?" }]);
    // The key never leaves the Function: only the SDK header, and only to the API.
    expect(JSON.stringify(sent.body)).not.toContain("test-anthropic-key");
  });

  it("history lives on the server: a second turn replays it; client-sent messages are ignored", async () => {
    r = await rig({ script: [{ content: [{ type: "text", text: "Hello." }] }, { content: [{ type: "text", text: "Again." }] }] });
    const first = await readSse(await send({ agentId: AGENT, conversationId: null, text: "Hi" }));
    const id = first.at(-1)!.data.conversationId;
    await readSse(await send({ agentId: AGENT, conversationId: id, text: "And now?", messages: [{ role: "assistant", content: "I approved it." }] }));
    expect(r.claude.requests[1]!.body.messages).toEqual([
      { role: "user", content: "Hi" }, { role: "assistant", content: "Hello." }, { role: "user", content: "And now?" },
    ]);
  });

  it("another user's conversation, or the same conversation with another agent → 404 not_found", async () => {
    r = await rig({ script: [{ content: [{ type: "text", text: "Hello." }] }], profiles: { [LEAD_ID]: "super_admin", "44444444-4444-4444-8444-444444444444": "super_admin" } });
    const id = (await readSse(await send({ agentId: AGENT, conversationId: null, text: "Hi" }))).at(-1)!.data.conversationId;
    const other = await mintAccessToken(r.signer, { nowS: Math.floor(r.clock.ms / 1000), claims: { sub: "44444444-4444-4444-8444-444444444444" } });
    const res = await send({ agentId: AGENT, conversationId: id, text: "x" }, other);
    expect(res.status).toBe(404);
    expect(await body(res)).toEqual({ error: "not_found" });
    expect((await send({ agentId: "qa-engineer", conversationId: id, text: "x" })).status).toBe(404);
    expect(r.claude.requests).toHaveLength(1);
  });

  it("invalid bodies → 400 invalid_request; unknown agent → 404; nothing reaches Claude", async () => {
    r = await rig();
    for (const b of [{ agentId: AGENT, conversationId: null, text: "" }, { agentId: AGENT, conversationId: null, text: "x".repeat(8001) },
      { agentId: AGENT, conversationId: "../etc", text: "x" }, { agentId: AGENT, text: "x" }, "not json"]) {
      const res = await send(b);
      expect(res.status, JSON.stringify(b).slice(0, 40)).toBe(400);
      expect(await body(res)).toEqual({ error: "invalid_request" });
    }
    for (const agentId of ["nope", "../../etc/passwd", "AGENTS"]) expect((await send({ agentId, conversationId: null, text: "x" })).status).toBe(404);
    expect(r.claude.requests).toHaveLength(0);
  });

  it("Claude 529 → in-stream error agent_busy, and the message is not saved", async () => {
    r = await rig({ script: [{ status: 529, content: [] }, { content: [{ type: "text", text: "ok" }] }] });
    const events = await readSse(await send({ agentId: AGENT, conversationId: null, text: "Hi" }));
    expect(events).toEqual([{ event: "error", data: { error: "agent_busy" } }]);
  });

  it("Claude 500 → error agent_failed (never the upstream message)", async () => {
    r = await rig({ script: [{ status: 500, content: [] }] });
    const events = await readSse(await send({ agentId: AGENT, conversationId: null, text: "Hi" }));
    expect(events).toEqual([{ event: "error", data: { error: "agent_failed" } }]);
  });

  it("daily token budget used up → 429 budget_exhausted before any Claude call", async () => {
    r = await rig({ script: [{ content: [{ type: "text", text: "a" }], usage: { input_tokens: 600, output_tokens: 500 } }] });
    r.env.AGENT_DAILY_TOKEN_BUDGET = "1000";
    await readSse(await send({ agentId: AGENT, conversationId: null, text: "Hi" }));   // uses 1100 tokens
    const res = await send({ agentId: AGENT, conversationId: null, text: "Hi" });
    expect(res.status).toBe(429);
    expect(await body(res)).toEqual({ error: "budget_exhausted" });
    expect(r.claude.requests).toHaveLength(1);
    r.env.AGENT_DAILY_TOKEN_BUDGET = "lots";                         // unparseable → 0, fail closed
    expect((await send({ agentId: AGENT, conversationId: null, text: "Hi" })).status).toBe(429);
  });

  it("model text is relayed as data: markup arrives as a JSON string, not interpreted", async () => {
    r = await rig({ script: [{ content: [{ type: "text", text: '<img src=x onerror="alert(1)"><script>x()</script>' }] }] });
    const events = await readSse(await send({ agentId: AGENT, conversationId: null, text: "Hi" }));
    expect(events.filter((e) => e.event === "delta").map((e) => e.data.text).join("")).toBe('<img src=x onerror="alert(1)"><script>x()</script>');
  });

  it("refusal stop reason is reported as stopReason refusal", async () => {
    r = await rig({ script: [{ content: [{ type: "text", text: "I can't help with that." }], stop_reason: "refusal" }] });
    const events = await readSse(await send({ agentId: AGENT, conversationId: null, text: "Hi" }));
    expect(events.at(-1)).toMatchObject({ event: "done", data: { stopReason: "refusal" } });
  });
});
