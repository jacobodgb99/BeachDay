// netlify/functions/chat.mts (shape). A streaming Netlify Function: requireSuperAdmin already ran (doc 04 §5.2)
// and passed the verified caller's user id (JWT `sub`) as ownerId. Relays Claude text deltas to the browser as our own minimal SSE format.
// Docs: Netlify streaming functions return a Response with a ReadableStream body (60 s limit);
// Claude streaming events: message_start → content_block_* → message_delta → message_stop.
import Anthropic from "@anthropic-ai/sdk";

const MODEL_BY_ALIAS: Record<string, string> = {
  opus: "claude-opus-5-5", inherit: "claude-opus-5-5", sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5", fable: "claude-fable-5-2",
};
export const modelFor = (alias?: string) => MODEL_BY_ALIAS[alias ?? "opus"] ?? MODEL_BY_ALIAS.opus!;

type Agent = { name: string; model?: string; effort?: "low" | "medium" | "high"; systemPrompt: string };

/** Server-owned transcripts (Netlify Blobs in production). OWASP LLM cheat sheet: "Conversation history received
 *  from the client is untrusted input… keep the authoritative transcript on the server and accept only a
 *  server-issued conversation or message identifier from the client." */
export interface TranscriptStore {
  load(conversationId: string, ownerId: string): Promise<Anthropic.MessageParam[] | null>;
  save(conversationId: string, ownerId: string, messages: Anthropic.MessageParam[]): Promise<void>;
}

export function chatHandler(client: Anthropic, agent: Agent, store: TranscriptStore, ownerId: string) {
  return async (req: Request): Promise<Response> => {
    const { conversationId, text } = (await req.json()) as { conversationId: string; text: string };
    if (typeof text !== "string" || text.length === 0 || text.length > 8000) return Response.json({ error: "Message must be 1–8000 characters." }, { status: 400 });
    const history = await store.load(conversationId, ownerId);
    if (!history) return Response.json({ error: "Unknown conversation." }, { status: 404 });   // also: not this user's
    const messages: Anthropic.MessageParam[] = [...history, { role: "user", content: text }];
    const enc = new TextEncoder();
    const send = (c: ReadableStreamDefaultController, event: string, data: unknown) =>
      c.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));

    const body = new ReadableStream({
      async start(controller) {
        try {
          const stream = client.messages.stream({
            model: modelFor(agent.model),
            max_tokens: 2048,
            system: [{ type: "text", text: agent.systemPrompt, cache_control: { type: "ephemeral" } }],
            messages,
            output_config: { effort: agent.effort ?? "medium" },
          } as any, { signal: req.signal, timeout: 55_000 });          // stay under Netlify's 60 s
          stream.on("text", (text) => send(controller, "text", { text }));
          const final = await stream.finalMessage();
          // Always look at stop_reason before trusting the content.
          const reply = final.content.filter((b) => b.type === "text").map((b: any) => b.text).join("");
          await store.save(conversationId, ownerId, [...messages, { role: "assistant", content: reply }]);
          send(controller, "done", { stop_reason: final.stop_reason, usage: final.usage });
        } catch (err) {
          const status = (err as any)?.status;
          send(controller, "error", { message: status === 529 || status === 429 ? "Claude is busy. Try again in a minute." : "Chat failed." , status });
        } finally {
          controller.close();
        }
      },
    });
    return new Response(body, { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
  };
}

/** Browser-side reader for our SSE format (fetch + ReadableStream; EventSource can't POST). */
export async function* readSse(res: Response): AsyncGenerator<{ event: string; data: any }> {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buf += value;
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const event = /^event: (.*)$/m.exec(chunk)?.[1] ?? "message";
      const data = /^data: (.*)$/m.exec(chunk)?.[1];
      if (data) yield { event, data: JSON.parse(data) };
    }
  }
}
