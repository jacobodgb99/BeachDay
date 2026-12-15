import { resolve } from "node:path";

// Constants shared by playwright.config.ts (Node, main process) and the test helpers (workers).
// Everything here is FAKE. The e2e build is a LOCAL build (BEACHDAY_LOCAL_BUILD=1) with this clearly fake public pair, so the
// sign-in UI can be exercised while every request to *.supabase.co is answered by a route mock. No real key exists in CI.

/** A syntactically valid project URL (`https://<ref>.supabase.co`, scripts/lib/env-rules.mjs) for a project that does not exist. */
export const SUPABASE_REF = "abcdefghijklmnop";
export const SUPABASE_URL = `https://${SUPABASE_REF}.supabase.co`;
/** Matches /^sb_publishable_[A-Za-z0-9_-]{10,}$/ and says what it is. */
export const PUBLISHABLE_KEY = "sb_publishable_E2E_FAKE_NOT_A_REAL_KEY";
/** The localStorage key supabase-js 2.120.0 uses for the session: sb-<ref>-auth-token. */
export const STORAGE_KEY = `sb-${SUPABASE_REF}-auth-token`;

/** Environment for the build that the e2e suite serves. Overrides anything in the caller's shell, so a real value can never leak in. */
export const E2E_BUILD_ENV = {
  BEACHDAY_LOCAL_BUILD: "1",
  VITE_SUPABASE_URL: SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
} as const;

/** The private copy of dist/ the e2e suite serves and reads (tests/e2e/helpers/snapshot-dist.mjs). Not dist/: other builds rewrite that. */
export const E2E_DIST = resolve(import.meta.dirname, "..", "..", "..", "node_modules", ".cache", "beachday-e2e", "dist");
