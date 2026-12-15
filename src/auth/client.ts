// The browser Supabase client (auth.md §7). Only the project URL and the publishable key, both public by design.
import { createClient, type SupabaseClient, type SupportedStorage } from "@supabase/supabase-js";
import type { PublicSupabaseConfig } from "./config.ts";

/**
 * Auth options, fixed (SEC-05 reads this object, so a refactor can't drop PKCE).
 * - flowType 'pkce': supabase-js defaults to the implicit flow (auth-js 2.120.0 DEFAULT_OPTIONS), which would put tokens in
 *   the URL fragment. With PKCE, auth-js also refuses an implicit-flow fragment (`#access_token=…`) handed to our pages.
 * - detectSessionInUrl false: auth-js would otherwise exchange a `?code=` on ANY page that loads this client. Only
 *   /auth/callback turns a code into a session, by an explicit exchangeCodeForSession (src/auth/api.ts), so it can tell
 *   "opened in another browser" apart and strip the code itself. (auth.md §7 lists `true`; this is the stricter choice, Needs → Ellis.)
 * - persistSession, autoRefreshToken: the defaults, written out. The session lives in localStorage under sb-<ref>-auth-token.
 */
export const AUTH_CLIENT_OPTIONS = Object.freeze({
  flowType: "pkce",
  detectSessionInUrl: false,
  persistSession: true,
  autoRefreshToken: true,
} as const);

export interface ClientOverrides {
  /** Tests only: a recording fetch. */
  readonly fetch?: typeof fetch;
  /** Tests only: in-memory storage (Node has no localStorage). */
  readonly storage?: SupportedStorage;
}

/** Builds a client. The fixed options are applied last, so no override can change the flow. */
export function createAuthClient(config: PublicSupabaseConfig, overrides: ClientOverrides = {}): SupabaseClient {
  return createClient(config.url, config.publishableKey, {
    auth: { ...(overrides.storage ? { storage: overrides.storage } : {}), ...AUTH_CLIENT_OPTIONS },
    ...(overrides.fetch ? { global: { fetch: overrides.fetch } } : {}),
  });
}
