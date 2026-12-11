// Stand-in for src/auth/**: a browser client with flowType 'pkce' and the helpers the screens share.
// Rendering uses textContent only (no HTML sinks).
const cfg = window.BD;
export const sb = window.SB.createClient(cfg.supabaseUrl, cfg.publishableKey, {
  auth: { flowType: "pkce", detectSessionInUrl: false },
});
export const origin = location.origin;
const deck = await (await fetch("/copy.auth.en.json")).json();
/** Copy from Wren's deck. A missing key throws, so a renamed key fails the suite instead of showing "undefined". */
export const t = (key, vars = {}) => {
  const entry = deck[key];
  if (!entry) throw new Error(`missing copy key ${key}`);
  return entry.text.replace(/\{(\w+)\}/g, (_, n) => String(vars[n] ?? `{${n}}`));
};
export function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, "");
    else if (v !== false && v != null) node.setAttribute(k, String(v));
  }
  for (const kid of kids) if (kid) node.append(kid);
  return node;
}
/** Map a supabase-js error to a copy key. Never says which part of the credentials was wrong. */
export function classify(error) {
  if (!navigator.onLine) return "auth.error.offline";
  if (error?.code === "invalid_credentials") return "auth.error.signInFailed";
  if (error?.code === "over_request_rate_limit") return "auth.error.rateLimited";
  if (error?.name === "AuthRetryableFetchError" || error?.status === 0 || error?.status >= 500) return "unavailable";
  return "auth.error.unknown";
}
