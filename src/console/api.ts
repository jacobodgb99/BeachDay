// The console's only door to /api/* (doc 04 §5.2): one bearer JWT in the Authorization header, no cookies (credentials "omit"),
// nothing in the URL but ids, a timeout on every call, and no automatic retry anywhere (Approve above all).
// A failure is a contract code or one of four plain kinds; the screens map it to Wren's words, never to server text.
import type { ApiErrorCode } from "../types/console.ts";
import { API_ERROR_STATUS } from "../types/console.ts";

export type Failure =
  | { readonly kind: "code"; readonly code: ApiErrorCode }
  | { readonly kind: "offline" | "network" | "server" | "unknown" | "timeout" | "aborted" };

export type Result<T> = { readonly ok: true; readonly status: number; readonly data: T } | { readonly ok: false; readonly failure: Failure };

export const isApiCode = (v: unknown): v is ApiErrorCode => typeof v === "string" && Object.hasOwn(API_ERROR_STATUS, v);

/** Copy key for a failure (console-flows §11, "Other failures"). */
export function failureKey(f: Failure): string {
  switch (f.kind) {
    case "code": return `console.error.${f.code}`;
    case "offline": return "console.error.offline";
    case "network": return "console.error.network";
    case "server":
    case "timeout": return "console.error.server";
    default: return "console.error.unknown";
  }
}

export async function failureFrom(res: Response): Promise<Failure> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // not JSON: a platform error page or an empty body
  }
  const code = typeof body === "object" && body !== null ? (body as { error?: unknown }).error : undefined;
  if (isApiCode(code)) return { kind: "code", code };
  if (res.status === 429) return { kind: "code", code: "rate_limited" }; // Netlify's own rate-limit answer has no body
  if (res.status >= 500) return { kind: "server" };
  return { kind: "unknown" };
}

function thrownFailure(err: unknown, timedOut: boolean, isOnline: () => boolean): Failure {
  if (timedOut) return { kind: "timeout" };
  if (err instanceof DOMException && err.name === "AbortError") return { kind: "aborted" };
  return isOnline() ? { kind: "network" } : { kind: "offline" };
}

export interface ApiDeps {
  readonly getToken: () => Promise<string | null>;
  readonly fetch?: typeof fetch;
  readonly isOnline?: () => boolean;
}

export interface SendOptions {
  readonly body?: unknown;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  /** Accept header; the chat stream asks for text/event-stream. */
  readonly accept?: string;
}

export interface Api {
  /** The raw response on 2xx; a Failure otherwise. The caller reads the body (the chat streams it). */
  send(method: "GET" | "POST", path: string, opts?: SendOptions): Promise<{ ok: true; res: Response; done: () => void } | { ok: false; failure: Failure }>;
  get<T>(path: string, timeoutMs?: number): Promise<Result<T>>;
  post<T>(path: string, body: unknown, timeoutMs?: number): Promise<Result<T>>;
}

const PATH = /^\/api\/[A-Za-z0-9/_-]+(\?[A-Za-z0-9=&_-]*)?$/;

export function createApi(deps: ApiDeps): Api {
  const doFetch = deps.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const isOnline = deps.isOnline ?? (() => navigator.onLine);

  const send: Api["send"] = async (method, path, opts = {}) => {
    if (!PATH.test(path)) throw new Error("api: unexpected path");
    if (!isOnline()) return { ok: false, failure: { kind: "offline" } };
    const token = await deps.getToken();
    if (!token) return { ok: false, failure: { kind: "code", code: "no_token" } };
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, opts.timeoutMs ?? 20_000);
    const onOuterAbort = () => controller.abort();
    opts.signal?.addEventListener("abort", onOuterAbort, { once: true });
    const done = () => {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onOuterAbort);
    };
    const headers: Record<string, string> = { authorization: `Bearer ${token}`, accept: opts.accept ?? "application/json" };
    if (opts.body !== undefined) headers["content-type"] = "application/json";
    try {
      const res = await doFetch(path, {
        method, headers, credentials: "omit", cache: "no-store", redirect: "error", signal: controller.signal,
        ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      });
      if (!res.ok) {
        const failure = await failureFrom(res);
        done();
        return { ok: false, failure };
      }
      return { ok: true, res, done };
    } catch (err) {
      done();
      return { ok: false, failure: thrownFailure(err, timedOut, isOnline) };
    }
  };

  async function json<T>(method: "GET" | "POST", path: string, body: unknown, timeoutMs: number): Promise<Result<T>> {
    const r = await send(method, path, { ...(body !== undefined ? { body } : {}), timeoutMs });
    if (!r.ok) return r;
    try {
      const data = (await r.res.json()) as T;
      return { ok: true, status: r.res.status, data };
    } catch {
      return { ok: false, failure: { kind: "unknown" } };
    } finally {
      r.done();
    }
  }

  return {
    send,
    get: (path, timeoutMs = 20_000) => json("GET", path, undefined, timeoutMs),
    post: (path, body, timeoutMs = 20_000) => json("POST", path, body, timeoutMs),
  };
}
