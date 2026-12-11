// Shared contracts (owned by the software architect). Pure types + one runtime guard per boundary.

/** A beach from public/data/beaches.json. */
export type Beach = {
  id: string;               // "miami-beach"
  name: string;
  lat: number; lon: number;
  ripForecastUrl: `https://${string}`; // D-002: link out to NWS, never proxy
};

/** One hour after parsing Open-Meteo. Marine values can be missing (null cells, far grid snap). */
export type Hour = {
  time: string;             // local ISO "2026-12-11T12:00" in America/New_York
  airF: number;
  windMph: number; gustMph: number;
  rainPct: number;
  uv: number;
  code: number;             // WMO weather code
  waveFt: number | null;    // null = marine data unavailable (UX state S7)
};

export type Verdict = "Great" | "Good" | "Fair" | "Poor";

export type DayScore = {
  date: string;             // "2026-12-11"
  score: number;            // 0–100
  verdict: Verdict;
  best: { start: string; end: string } | null;
  reasons: string[];
  advisories: { kind: "thunder" | "heat" | "uv" | "fog" | "surf"; text: string }[];
  marineMissing: boolean;
};

/** Console API: the browser sends only these. History lives on the server (OWASP LLM guidance). */
export type ChatRequest = { conversationId: string; text: string };
export type ApproveRequest = { proposalId: string };

/** Runtime guard at the Function boundary: types don't exist at runtime, so check shape and size. */
export function parseChatRequest(body: unknown): ChatRequest {
  if (typeof body !== "object" || body === null) throw new TypeError("body must be an object");
  const { conversationId, text } = body as Record<string, unknown>;
  if (typeof conversationId !== "string" || !/^[a-z0-9-]{8,64}$/.test(conversationId)) throw new TypeError("bad conversationId");
  if (typeof text !== "string" || text.length === 0 || text.length > 8000) throw new TypeError("text must be 1–8000 chars");
  return { conversationId, text };
}
