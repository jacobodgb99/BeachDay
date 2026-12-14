// Browser entry 1: @supabase/auth-js alone (Auth only, about 23 kB gzip when measured).
import { GoTrueClient } from "@supabase/auth-js";
const { supabase, key } = window.__BD; // set by /config.js (a same-origin script, so CSP script-src 'self' holds)
window.bd = new GoTrueClient({
  url: `${supabase}/auth/v1`,
  headers: { apikey: key },
  flowType: "pkce",
  persistSession: true,
  autoRefreshToken: false,
  detectSessionInUrl: true,
  storageKey: "bd-auth",
});
