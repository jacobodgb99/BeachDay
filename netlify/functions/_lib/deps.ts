// The outside world each Function talks to, in one place, so Function tests can swap in fakes:
// a local Blobs server, a scripted Claude API, a fake GitHub Git Data API and a recording fetch.
// Production uses the defaults below. Nothing in a request can reach setDepsForTests.
import Anthropic from "@anthropic-ai/sdk";
import type { VerifyAccessToken } from "../../../src/types/auth.ts";
import { verifyAccessToken } from "./supabase-auth.ts";

export type Env = Readonly<Record<string, string | undefined>>;

/** Options passed to getStore() besides name and consistency (tests point these at a local BlobsServer). */
export interface BlobsOptions {
  readonly siteID?: string;
  readonly token?: string;
  readonly edgeURL?: string;
  readonly uncachedEdgeURL?: string;
}

export interface Deps {
  /** Environment, read per request (never cached at module load). */
  env: () => Env;
  /** Wall clock in milliseconds. */
  now: () => number;
  /** Juno's token and role check (`_lib/supabase-auth.ts`). */
  verifyAccessToken: VerifyAccessToken;
  /** Builds the Claude client. Production: our own key, no base URL override (D-006). */
  anthropic: (opts: { apiKey: string; timeoutMs: number; maxRetries: number }) => Anthropic;
  /** GitHub REST base URL. */
  githubApi: string;
  /** fetch used for GitHub and for invoking the background Function. */
  fetch: typeof fetch;
  /** Extra getStore() options; empty in production (Netlify injects the context). */
  blobs: BlobsOptions;
  /** Where `.claude/agents`, `.claude/skills` and `knowledge/` live (netlify.toml included_files, cwd-relative). */
  repoRoot: () => string;
  /** Delay between GitHub writes (GitHub asks for ~1 s between mutating requests). */
  githubWriteGapMs: number;
}

const defaults: Deps = {
  env: () => process.env,
  now: () => Date.now(),
  verifyAccessToken,
  anthropic: ({ apiKey, timeoutMs, maxRetries }) =>
    // baseURL pinned: ANTHROPIC_BASE_URL is refused by the env guard anyway (D-006); this keeps the SDK from reading it.
    new Anthropic({ apiKey, baseURL: "https://api.anthropic.com", timeout: timeoutMs, maxRetries }),
  githubApi: "https://api.github.com",
  fetch: (input, init) => fetch(input, init),
  blobs: {},
  repoRoot: () => process.cwd(),
  githubWriteGapMs: 1000,
};

let current: Deps = { ...defaults };

export function deps(): Deps {
  return current;
}

/** Tests only: override some dependencies. */
export function setDepsForTests(patch: Partial<Deps>): void {
  current = { ...current, ...patch };
}

/** Tests only: back to production defaults. */
export function resetDeps(): void {
  current = { ...defaults };
}
