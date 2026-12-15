// Server-sent events reader for POST /api/chat (wire format: src/types/console.ts ChatStreamEvent, doc 04 §3.1).
// Pure: no DOM, no fetch. EventSource can't POST or send Authorization, so the chat reads fetch's body and feeds this parser.
import type { ChatStopReason, ChatStreamErrorCode, ChatStreamEvent } from "../types/console.ts";

export interface SseFrame {
  readonly event: string;
  readonly data: string;
}

export interface SseParser {
  /** Feed decoded text; returns every frame completed by it. */
  push(text: string): SseFrame[];
  /** End of stream: a trailing frame without its blank line is dropped (it may be cut off). */
  flush(): SseFrame[];
}

const MAX_BUFFER = 1_000_000; // a frame bigger than this is not ours

function parseBlock(block: string): SseFrame | null {
  let event = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line === "" || line.startsWith(":")) continue; // comments are keep-alives
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  }
  return data.length === 0 ? null : { event, data: data.join("\n") };
}

export function createSseParser(): SseParser {
  let buffer = "";
  let pendingCr = false;
  return {
    push(text) {
      let chunk = text;
      if (pendingCr && chunk.startsWith("\n")) chunk = chunk.slice(1);
      pendingCr = chunk.endsWith("\r");
      buffer += chunk.replace(/\r\n?/g, "\n");
      if (buffer.length > MAX_BUFFER) throw new Error("sse: frame too large");
      const frames: SseFrame[] = [];
      let at: number;
      while ((at = buffer.indexOf("\n\n")) !== -1) {
        const frame = parseBlock(buffer.slice(0, at));
        buffer = buffer.slice(at + 2);
        if (frame) frames.push(frame);
      }
      return frames;
    },
    flush() {
      buffer = "";
      return [];
    },
  };
}

const STOP_REASONS: readonly ChatStopReason[] = ["end_turn", "max_tokens", "refusal", "other"];
const STREAM_ERRORS: readonly ChatStreamErrorCode[] = ["agent_busy", "agent_failed"];
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A frame as a contract event, or null for anything unknown or malformed (ignored, never shown). */
export function toChatEvent(frame: SseFrame): ChatStreamEvent | null {
  let data: unknown;
  try {
    data = JSON.parse(frame.data);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  if (frame.event === "delta" && typeof data.text === "string") return { event: "delta", data: { text: data.text } };
  if (frame.event === "done" && typeof data.conversationId === "string") {
    const reason = STOP_REASONS.find((r) => r === data.stopReason) ?? "other";
    return { event: "done", data: { conversationId: data.conversationId, stopReason: reason } };
  }
  if (frame.event === "error") {
    const code = STREAM_ERRORS.find((c) => c === data.error) ?? "agent_failed";
    return { event: "error", data: { error: code } };
  }
  return null;
}
