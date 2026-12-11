import { sb, t, el, classify, origin } from "/shared.js";

const sheet = document.getElementById("sheet");
const button = document.getElementById("account-button");
const pageStatus = document.getElementById("page-status");
button.textContent = t("auth.account.button");
let view = "signin";
let email = ""; // redundant entry (WCAG 3.3.7): kept in memory between views, the password never is
let checkKind = "reset";

const open = (v) => { view = v; render(); if (!sheet.open) sheet.showModal(); focusHeading(); };
const focusHeading = () => document.getElementById("sheet-title")?.focus();
button.addEventListener("click", async () => {
  const { data } = await sb.auth.getSession(); // reads local storage only
  open(data.session ? "signedin" : "signin");
});
sheet.addEventListener("close", () => { view = "signin"; });

function field(id, labelKey, props) {
  const input = el("input", { id, name: id, "aria-describedby": `${id}-error`, ...props });
  return [el("label", { for: id, text: t(labelKey) }), input, el("p", { id: `${id}-error`, class: "err" })];
}
function passwordRow(id, labelKey, autocomplete, hint) {
  const [label, input, error] = field(id, labelKey, { type: "password", autocomplete });
  if (hint) input.setAttribute("aria-describedby", `${id}-hint ${id}-error`);
  const toggle = el("button", { type: "button", text: t("auth.field.showPassword"), onclick: () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    toggle.textContent = t(show ? "auth.field.hidePassword" : "auth.field.showPassword");
  } });
  return [label, el("div", { class: "row" }, input, toggle), hint ? el("p", { id: `${id}-hint`, class: "hint", text: hint }) : null, error];
}
function emailField(autocomplete) {
  const nodes = field("email", "auth.field.email", { type: "email", autocomplete, autocapitalize: "none", spellcheck: "false", inputmode: "email" });
  nodes[1].value = email;
  return nodes;
}
const invalid = (id, key) => {
  const input = document.getElementById(id);
  input.setAttribute("aria-invalid", "true");
  document.getElementById(`${id}-error`).textContent = "⚠ " + t(key);
  return input;
};
function validate({ needEmail = true, needPassword = true, newPassword = false }) {
  let first = null;
  for (const id of ["email", "password"]) document.getElementById(id)?.removeAttribute("aria-invalid");
  for (const id of ["email-error", "password-error"]) { const n = document.getElementById(id); if (n) n.textContent = ""; }
  const value = document.getElementById("email")?.value.trim() ?? "";
  if (needEmail) {
    if (!value) first = invalid("email", "auth.error.emailRequired");
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) first = invalid("email", "auth.error.emailInvalid");
  }
  const pw = document.getElementById("password")?.value ?? "";
  if (needPassword && !pw) first ??= invalid("password", "auth.error.passwordRequired");
  else if (newPassword && pw.length < 8) first ??= invalid("password", "auth.error.passwordShort");
  first?.focus();
  return !first;
}
const showAlert = (key) => {
  const a = document.getElementById("alert");
  a.replaceChildren();
  if (key === "unavailable") {
    a.append(el("strong", { text: t("auth.unavailable.title") }), el("p", { text: t("auth.unavailable.body") }));
  } else a.textContent = t(key);
};
const setBusy = (key) => {
  document.getElementById("status").textContent = key ? t(key) : "";
  document.getElementById("submit").setAttribute("aria-disabled", key ? "true" : "false");
};

function googleButton() {
  const g = el("button", { type: "button", class: "google", id: "google" },
    el("span", { "aria-hidden": "true", text: "G" }), el("span", { text: t("auth.google.button") }));
  g.addEventListener("click", async () => {
    g.querySelector("span:last-child").textContent = t("auth.google.opening");
    g.setAttribute("aria-busy", "true");
    const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${origin}/auth/callback` } });
    if (error) { g.removeAttribute("aria-busy"); showAlert(classify(error) === "unavailable" ? "unavailable" : "auth.google.failed"); }
  });
  return g;
}

function form(titleKey, submitKey, fields, onSubmit, extra = []) {
  const f = el("form", { novalidate: true, "aria-labelledby": "sheet-title" }, ...fields.flat(),
    el("div", { id: "alert", role: "alert" }), el("p", { id: "status", role: "status" }),
    el("button", { id: "submit", type: "submit", class: "primary", text: t(submitKey), "aria-disabled": "false" }), ...extra);
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    if (document.getElementById("submit").getAttribute("aria-disabled") === "true") return;
    onSubmit();
  });
  return f;
}
const linkButton = (key, to) => el("button", { type: "button", class: "link", text: t(key), onclick: () => {
  email = document.getElementById("email")?.value.trim() ?? email; open(to);
} });

function render() {
  const head = (key) => el("div", { class: "row" }, el("h2", { id: "sheet-title", tabindex: "-1", text: t(key) }),
    el("button", { type: "button", text: t("auth.close"), onclick: () => sheet.close() }));
  document.title = `${view} · Beach Day`;
  const children = [];
  if (view === "signin") {
    children.push(head("auth.signIn.title"), el("p", { text: t("auth.account.signedOutIntro") }), googleButton(),
      el("p", { class: "divider", text: t("auth.divider.or") }),
      form("auth.signIn.title", "auth.action.signIn", [emailField("username"), passwordRow("password", "auth.field.password", "current-password")], async () => {
        email = document.getElementById("email").value.trim();
        if (!validate({})) return;
        setBusy("auth.status.signingIn");
        const { data, error } = await sb.auth.signInWithPassword({ email, password: document.getElementById("password").value });
        setBusy(null);
        if (error) { document.getElementById("password").value = ""; return showAlert(classify(error)); }
        sheet.close();
        pageStatus.textContent = t("auth.account.signedInAs", { email: data.user.email });
      }, [linkButton("auth.action.forgotPassword", "forgot"), linkButton("auth.action.createInstead", "signup")]));
  } else if (view === "signup") {
    children.push(head("auth.signUp.title"),
      form("auth.signUp.title", "auth.action.createAccount", [emailField("username"), passwordRow("password", "auth.field.newPassword", "new-password", t("auth.hint.passwordLength", { min: 8 }))], async () => {
        email = document.getElementById("email").value.trim();
        if (!validate({ newPassword: true })) return;
        setBusy("auth.status.creating");
        const { error } = await sb.auth.signUp({ email, password: document.getElementById("password").value, options: { emailRedirectTo: `${origin}/auth/callback` } });
        setBusy(null);
        const key = error ? classify(error) : null;
        if (key && key !== "auth.error.unknown") return showAlert(key);
        checkKind = "signUp"; open("checkemail"); // same screen whether or not the address already has an account
      }, [linkButton("auth.action.signInInstead", "signin")]));
  } else if (view === "forgot") {
    children.push(head("auth.forgot.title"), el("p", { text: t("auth.forgot.intro") }),
      form("auth.forgot.title", "auth.action.sendLink", [emailField("email")], async () => {
        email = document.getElementById("email").value.trim();
        if (!validate({ needPassword: false })) return;
        setBusy("auth.status.sending");
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${origin}/auth/callback` });
        setBusy(null);
        // A per-address email limit is shown as success: showing it would reveal which addresses have accounts.
        if (error && error.code !== "over_email_send_rate_limit") {
          const key = classify(error);
          if (key !== "auth.error.unknown") return showAlert(key);
        }
        checkKind = "reset"; open("checkemail");
      }, [linkButton("auth.action.backToSignIn", "signin")]));
  } else if (view === "checkemail") {
    children.push(head("auth.checkEmail.title"),
      el("p", { text: t(checkKind === "reset" ? "auth.checkEmail.reset" : "auth.checkEmail.signUp", { email }) }),
      el("p", { text: t("auth.checkEmail.timing") }), el("p", { text: t("auth.checkEmail.sameBrowser") }),
      linkButton("auth.action.useOtherEmail", checkKind === "reset" ? "forgot" : "signup"));
  } else {
    children.push(head("auth.account.title"), el("p", { id: "who", text: "" }),
      el("button", { type: "button", id: "signout", text: t("auth.action.signOut"), onclick: async () => { await sb.auth.signOut({ scope: "local" }); done(); } }),
      el("button", { type: "button", id: "signout-all", text: t("auth.action.signOutEverywhere"), onclick: async () => {
        const { error } = await sb.auth.signOut({ scope: "global" });
        if (error) return showAlert(classify(error) === "unavailable" ? "unavailable" : "auth.error.offline");
        done();
      } }), el("p", { class: "hint", text: t("auth.hint.signOutEverywhere") }), el("div", { id: "alert", role: "alert" }));
    sb.auth.getSession().then(({ data }) => { const w = document.getElementById("who"); if (w) w.textContent = t("auth.account.signedInAs", { email: data.session?.user.email ?? "" }); });
  }
  sheet.replaceChildren(...children);
}
function done() { sheet.close(); pageStatus.textContent = t("auth.status.signedOut"); }
