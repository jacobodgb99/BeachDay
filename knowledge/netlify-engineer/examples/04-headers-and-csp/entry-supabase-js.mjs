// Browser entry 2: the full @supabase/supabase-js client (about 56 kB gzip when measured).
import { createClient } from "@supabase/supabase-js";
const { supabase, key } = window.__BD;
window.bd = createClient(supabase, key, {
  auth: { flowType: "pkce", persistSession: true, autoRefreshToken: false, detectSessionInUrl: true },
}).auth;
