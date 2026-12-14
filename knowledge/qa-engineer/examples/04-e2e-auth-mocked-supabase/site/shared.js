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
export const MIN_PASSWORD = 15; // Ellis's proposal (docs/architecture/auth.md section 6); the copy only holds {min}
/** A labelled input followed by its error line: [label, input, error]. */
export function field(id, labelKey, props) {
  const input = el("input", { id, name: id, "aria-describedby": `${id}-error`, ...props });
  return [el("label", { for: id, text: t(labelKey) }), input, el("p", { id: `${id}-error`, class: "err" })];
}
/** Password field with a Show/Hide button (no confirm-password field, WCAG 3.3.7) and an optional hint. */
export function passwordRow(id, labelKey, autocomplete, hint) {
  const [label, input, error] = field(id, labelKey, { type: "password", autocomplete });
  if (hint) input.setAttribute("aria-describedby", `${id}-hint ${id}-error`);
  const toggle = el("button", { type: "button", text: t("auth.field.showPassword"), onclick: () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    toggle.textContent = t(show ? "auth.field.hidePassword" : "auth.field.showPassword");
  } });
  return [label, el("div", { class: "row" }, input, toggle), hint ? el("p", { id: `${id}-hint`, class: "hint", text: hint }) : null, error];
}
/** Field error: icon + text under the field, aria-invalid, returns the input so the caller can focus it. */
export function invalid(id, key, vars = {}) {
  const input = document.getElementById(id);
  input.setAttribute("aria-invalid", "true");
  document.getElementById(`${id}-error`).textContent = "⚠ " + t(key, vars);
  return input;
}
/** Map a supabase-js error to a copy key. Never says which part of the credentials was wrong. */
export function classify(error) {
  if (!navigator.onLine) return "auth.error.offline";
  if (error?.code === "invalid_credentials") return "auth.error.signInFailed";
  if (error?.code === "over_request_rate_limit") return "auth.error.rateLimited";
  if (error?.name === "AuthRetryableFetchError" || error?.status === 0 || error?.status >= 500) return "unavailable";
  return "auth.error.unknown";
}
