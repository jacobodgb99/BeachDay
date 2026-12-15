// POST /api/chat {agentId, conversationId|null, text} → 200 text/event-stream (doc 04 §3.1; contract src/types/console.ts).
// Wire format, one frame per event:  event: <name>\ndata: <JSON>\n\n
//   delta {text}  (zero or more) → exactly one of  done {conversationId, stopReason}  |  error {error: agent_busy|agent_failed}
//   ": ping" comment lines keep the connection open. Pre-stream refusals are normal JSON ApiErrorBody responses.
// History lives on the server (Blobs `conv/{id}`, owned by the caller's `sub` and bound to one agent); the browser sends
// only the new message (OWASP: client-sent history is untrusted). Token and role are checked once, at stream start.
// Platform rate-limit rule 1 of 2 (Free plan): 10 requests / 60 s per IP (doc 04 §5.5, console rules §8).
import type Anthropic from "@anthropic-ai/sdk";
import type { Config } from "@netlify/functions";
import type { ChatStopReason, ChatStreamEvent } from "../../src/types/console.ts";
import { loadAgent, type Agent } from "./_lib/agents.ts";
import { createGuard } from "./_lib/auth.ts";
import { readWithEtag, store } from "./_lib/blobs.ts";
import { billedTokens, claudeClient, FALLBACK_BETA, hasBudget, isBusy, recordUsage, systemBlocks } from "./_lib/claude.ts";
import { deps } from "./_lib/deps.ts";
import { apiError, log, readJsonObject } from "./_lib/http.ts";

const guard = createGuard(["POST"], "chat");

const CHAT = {
  maxTextChars: 8000,
  historyMessages: 30,
  historyChars: 100_000,
  maxTokens: 8000,
  effort: "low",            // chat: fast; jobs use the agent's effort or "high" (doc 04 §3)
  deadlineMs: 50_000,       // stay well under Netlify's 60 s for streaming Functions
  pingMs: 15_000,
} as const;

const CONV_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Text-only transcript: thinking blocks are not replayed, so trimming old turns never edits a thinking block. */
interface Conversation {
  readonly id: string;
  readonly ownerId: string;
  readonly agentId: string;
  readonly messages: { role: "user" | "assistant"; content: string }[];
  readonly updatedAt: string;
}

/** Last N messages within a size cap, starting with a user turn. */
function trimHistory(messages: Conversation["messages"]): Conversation["messages"] {
  const out: Conversation["messages"] = [];
  let chars = 0;
  for (let i = messages.length - 1; i >= 0 && out.length < CHAT.historyMessages; i--) {
    const m = messages[i]!;
    if (chars + m.content.length > CHAT.historyChars) break;
    chars += m.content.length;
    out.unshift(m);
  }
  while (out.length && out[0]!.role !== "user") out.shift();
  return out;
}

const mapStop = (s: string | null | undefined): ChatStopReason =>
  s === "end_turn" || s === "max_tokens" || s === "refusal" ? s : "other";

export default async (req: Request): Promise<Response> => {
  const caller = await guard(req, "standard");
  if (caller instanceof Response) return caller;

  const body = await readJsonObject(req, 64 * 1024);
  const text = body?.text, conversationId = body?.conversationId;
  if (!body || typeof text !== "string" || text.trim().length === 0 || text.length > CHAT.maxTextChars) return apiError("invalid_request");
  if (conversationId !== null && (typeof conversationId !== "string" || !CONV_ID.test(conversationId))) return apiError("invalid_request");

  const agent = await loadAgent(body.agentId);
  if (!agent) return apiError("not_found");

  const convs = store("conversations");
  let conv: Conversation;
  let etag: string | null = null;
  if (conversationId === null) {
    conv = { id: crypto.randomUUID(), ownerId: caller.userId, agentId: agent.summary.id, messages: [], updatedAt: "" };
  } else {
    const found = await readWithEtag<Conversation>(convs, `conv/${conversationId}`);
    // Another user's conversation, or one with another agent, is indistinguishable from a missing one.
    if (!found || found.data.ownerId !== caller.userId || found.data.agentId !== agent.summary.id) return apiError("not_found");
    conv = found.data;
    etag = found.etag;
  }

  if (!(await hasBudget(caller.userId))) return apiError("budget_exhausted");

  const messages: Anthropic.Beta.BetaMessageParam[] = [...trimHistory(conv.messages), { role: "user", content: text }];
  const system = await systemBlocks(agent, "chat");
  return stream(req, caller.userId, agent, conv, etag, text, messages, system);
};

function stream(req: Request, userId: string, agent: Agent, conv: Conversation, etag: string | null, text: string,
  messages: Anthropic.Beta.BetaMessageParam[], system: Anthropic.Beta.BetaTextBlockParam[]): Response {
  const enc = new TextEncoder();
  const abort = new AbortController();
  const started = deps().now();
  req.signal.addEventListener("abort", () => abort.abort(), { once: true });

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const write = (s: string) => { if (!closed) { try { controller.enqueue(enc.encode(s)); } catch { closed = true; } } };
      const send = (e: ChatStreamEvent) => write(`event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`);
      const ping = setInterval(() => write(": ping\n\n"), CHAT.pingMs);
      const deadline = setTimeout(() => abort.abort(), CHAT.deadlineMs);
      let outcome = "error";
      try {
        const client = claudeClient(CHAT.deadlineMs, 1);
        const s = client.beta.messages.stream({
          model: agent.summary.modelId,
          max_tokens: CHAT.maxTokens,
          output_config: { effort: CHAT.effort },
          betas: [FALLBACK_BETA],
          fallbacks: "default",
          system,
          messages,
        }, { signal: abort.signal });
        for await (const ev of s) {
          if (ev.type === "content_block_delta" && ev.delta.type === "text_delta" && ev.delta.text) send({ event: "delta", data: { text: ev.delta.text } });
        }
        const final = await s.finalMessage();
        await recordUsage(userId, billedTokens(final.usage));
        const reply = final.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
        const stopReason = mapStop(final.stop_reason);
        // Save the turn (only with a non-empty reply: the API rejects empty assistant text), conditioned on the
        // version we read, so two tabs can't silently overwrite each other's history.
        if (reply.trim() !== "") {
          const next: Conversation = { ...conv, messages: [...conv.messages, { role: "user", content: text }, { role: "assistant", content: reply }], updatedAt: new Date(deps().now()).toISOString() };
          const res = etag === null
            ? await store("conversations").setJSON(`conv/${conv.id}`, next, { onlyIfNew: true })
            : await store("conversations").setJSON(`conv/${conv.id}`, next, { onlyIfMatch: etag });
          if (!res.modified) throw new Error("conversation changed meanwhile");
        }
        send({ event: "done", data: { conversationId: conv.id, stopReason } });
        outcome = stopReason;
      } catch (err) {
        const busy = isBusy(err);
        send({ event: "error", data: { error: busy ? "agent_busy" : "agent_failed" } });
        outcome = busy ? "busy" : abort.signal.aborted ? "aborted" : "failed";
      } finally {
        clearInterval(ping);
        clearTimeout(deadline);
        log({ route: "chat", status: 200, user: userId, agent: agent.summary.id, conversation: conv.id, outcome, ms: deps().now() - started });
        if (!closed) { closed = true; try { controller.close(); } catch { /* client went away */ } }
      }
    },
    cancel() { abort.abort(); },
  });
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

export const config: Config = {
  path: "/api/chat",
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] },   // platform rule 1 of 2
};
