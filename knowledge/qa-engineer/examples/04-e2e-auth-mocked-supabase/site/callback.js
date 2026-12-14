// Stand-in for /auth/callback, the OAuth/PKCE return for Continue with Google ONLY (email links go to /auth/confirm): exchange the PKCE code, or say "wrong app or browser". supabase-js 2.120.0 ignores a
// ?code= that has no stored verifier, so the page must detect this itself. The code is always removed from the URL.
import { sb, t, el } from "/shared.js";

const root = document.getElementById("root");
document.getElementById("loading").textContent = t("auth.callback.loading");
const params = new URLSearchParams(location.search);
const code = params.get("code");
history.replaceState(null, "", location.pathname); // never leave a one-time code in the address bar
const screen = (...kids) => { root.replaceChildren(...kids); const h = root.querySelector("h1"); h.tabIndex = -1; h.focus(); };
const back = el("a", { href: "/", text: t("auth.action.backToForecast") });

if (!code) {
  screen(el("h1", { text: t("auth.link.expired.title") }), el("p", { text: t("auth.link.expired.body") }), back);
} else {
  const { error } = await sb.auth.exchangeCodeForSession(code);
  if (!error) {
    screen(el("h1", { text: t("auth.confirmed.title") }), el("p", { text: t("auth.confirmed.body") }), back);
  } else if (error.name === "AuthPKCECodeVerifierMissingError" || error.code === "pkce_code_verifier_not_found") {
    screen(el("h1", { text: t("auth.link.otherBrowser.title") }), el("p", { text: t("auth.link.otherBrowser.body") }),
      el("a", { href: "/", text: t("auth.action.signIn") }), back);
  } else if (error.name === "AuthRetryableFetchError") {
    screen(el("h1", { text: t("auth.unavailable.title") }), el("p", { text: t("auth.unavailable.body") }), back);
  } else {
    screen(el("h1", { text: t("auth.link.expired.title") }), el("p", { text: t("auth.link.expired.body") }), back);
  }
}
