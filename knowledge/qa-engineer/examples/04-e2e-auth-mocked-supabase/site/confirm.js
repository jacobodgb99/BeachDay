// Stand-in for /auth/confirm (docs/architecture/auth.md section 7): EVERY email link lands here, as
// /auth/confirm?token_hash=...&type=email|recovery. The page only verifies after a button tap (mail scanners open links, and a
// link that verifies on load is used up), with verifyOtp({ token_hash, type }). That needs no PKCE verifier, so it works in any browser.
// Session rule (security review 2026-12-14, D7): the link may open in a browser that is not the person's, so
//   type=email    -> signOut({ scope: "local" }) right after verifyOtp succeeds (the page says "sign in");
//   type=recovery -> keep the session only for the new-password form, then signOut({ scope: "global" }) after updateUser succeeds.
// The in-app typed-code path (app.js) is unchanged: it ends other sessions ("others") and this device stays signed in.
import { sb, t, el, classify, passwordRow, invalid, MIN_PASSWORD } from "/shared.js";

const root = document.getElementById("root");
document.getElementById("loading").textContent = t("auth.status.checking");
const params = new URLSearchParams(location.search);
const tokenHash = params.get("token_hash");
const type = params.get("type");
history.replaceState(null, "", location.pathname); // never leave a token_hash in the address bar
const screen = (...kids) => {
  root.replaceChildren(...kids);
  const h = root.querySelector("h1");
  h.id = "page-title"; h.tabIndex = -1; h.focus();
  document.title = `${h.textContent} · Beach Day`;
};
const link = (key, href) => el("a", { href, text: t(key) });
const forecast = () => link("auth.action.backToForecast", "/");

function expired() {
  screen(el("h1", { text: t("auth.link.expired.title") }), el("p", { role: "alert", text: t("auth.link.expired.body") }),
    link("auth.action.getNewLink", type === "recovery" ? "/?auth=forgot" : "/?auth=signup"), link("auth.action.backToSignIn", "/?auth=signin"), forecast());
}
function unavailable() {
  screen(el("h1", { text: t("auth.unavailable.title") }), el("p", { role: "alert", text: t("auth.unavailable.body") }), forecast());
}
function confirmed() {
  screen(el("h1", { text: t("auth.confirmed.title") }), el("p", { text: t("auth.confirmed.linkBody") }), link("auth.action.signIn", "/?auth=signin"), forecast());
}
function newPassword() {
  const alert = el("div", { id: "alert", role: "alert" });
  const status = el("p", { id: "status", role: "status" });
  const submit = el("button", { id: "submit", type: "submit", class: "primary", text: t("auth.action.saveNewPassword"), "aria-disabled": "false" });
  const form = el("form", { novalidate: true, "aria-labelledby": "page-title" },
    ...passwordRow("password", "auth.field.newPassword", "new-password", t("auth.hint.passwordLength", { min: MIN_PASSWORD })).filter(Boolean), alert, status, submit);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (submit.getAttribute("aria-disabled") === "true") return;
    const input = document.getElementById("password");
    input.removeAttribute("aria-invalid"); document.getElementById("password-error").textContent = "";
    if (!input.value) return invalid("password", "auth.error.passwordRequired").focus();
    if (input.value.length < MIN_PASSWORD) return invalid("password", "auth.error.passwordShort", { min: MIN_PASSWORD }).focus();
    submit.setAttribute("aria-disabled", "true"); status.textContent = t("auth.status.saving");
    const { error } = await sb.auth.updateUser({ password: input.value });
    submit.setAttribute("aria-disabled", "false"); status.textContent = "";
    if (error) {
      if (error.code === "weak_password") return invalid("password", "auth.error.passwordWeak").focus();
      if (error.code === "same_password") return invalid("password", "auth.error.passwordSame").focus();
      return classify(error) === "unavailable" ? unavailable() : void (alert.textContent = t(classify(error)));
    }
    await sb.auth.signOut({ scope: "global" }); // a link can open on any device: end every session, this one too
    screen(el("h1", { text: t("auth.recovery.doneLink") }), link("auth.action.signIn", "/?auth=signin"), forecast());
  });
  screen(el("h1", { text: t("auth.recovery.title") }), form);
}

if (!tokenHash || (type !== "email" && type !== "recovery")) {
  expired(); // also covers an old-style link, or any other `type` (we never verify a type we did not send)
} else {
  const status = el("p", { id: "status", role: "status" });
  const go = el("button", { type: "button", id: "continue", class: "primary", text: t("auth.action.continue"), "aria-disabled": "false" });
  go.addEventListener("click", async () => {
    if (go.getAttribute("aria-disabled") === "true") return;
    go.setAttribute("aria-disabled", "true"); status.textContent = t("auth.status.sending");
    const { error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) return error.code === "otp_expired" ? expired() : classify(error) === "unavailable" ? unavailable() : expired();
    if (type === "recovery") return newPassword();       // the session stays only for the form
    await sb.auth.signOut({ scope: "local" });           // type=email: nothing stays signed in on a browser that may not be the person's
    confirmed();
  });
  screen(el("h1", { text: t(type === "email" ? "auth.confirm.title" : "auth.forgot.title") }), el("p", { text: t("auth.confirm.body") }), go, status);
}
