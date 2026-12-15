// Types for import.meta.env in browser code. Only these two VITE_ variables may exist (scripts/check-env.mjs).
// They are PUBLIC by design (D-007): the Supabase project URL and the publishable key (sb_publishable_...).
/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** https://<project-ref>.supabase.co. Absent only in a local build (BEACHDAY_LOCAL_BUILD=1). */
  readonly VITE_SUPABASE_URL?: string;
  /** sb_publishable_... Absent only in a local build. */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
