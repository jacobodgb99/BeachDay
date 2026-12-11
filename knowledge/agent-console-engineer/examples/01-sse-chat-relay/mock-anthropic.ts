// A local stand-in for api.anthropic.com that replays the SSE stream shown in the streaming docs
// (https://platform.claude.com/docs/en/build-with-claude/streaming), so the real SDK can be tested offline.
import { createServer, type Server } from "node:http";

export type Scenario = "ok" | "overloaded" | "overloaded-once";
export function startMockAnthropic(scenario: Scenario = "ok"): Promise<{ url: string; server: Server; requests: any[] }> {
  const requests: any[] = [];
  let calls = 0;
  const server = createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    requests.push({ path: req.url, headers: req.headers, body: JSON.parse(body) });
    calls++;
    if (scenario === "overloaded" || (scenario === "overloaded-once" && calls === 1)) {
      res.writeHead(529, { "content-type": "application/json" });
      return res.end(JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }));
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const ev = (name: string, data: object) => res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
    ev("message_start", { type: "message_start", message: { id: "msg_test", type: "message", role: "assistant", content: [], model: JSON.parse(body).model, stop_reason: null, stop_sequence: null, usage: { input_tokens: 25, output_tokens: 1 } } });
    ev("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
    ev("ping", { type: "ping" });
    for (const t of ["Saturday looks ", "great: light wind ", "and 1 ft waves."]) ev("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } });
    ev("content_block_stop", { type: "content_block_stop", index: 0 });
    ev("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 15 } });
    ev("message_stop", { type: "message_stop" });
    res.end();
  });
  return new Promise(r => server.listen(0, () => r({ url: `http://127.0.0.1:${(server.address() as any).port}`, server, requests })));
}
