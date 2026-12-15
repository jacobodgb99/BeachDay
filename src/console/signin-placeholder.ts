// PLACEHOLDER sign-in view for the console, used only until Remy's mountable view (src/ui/auth/**) exists; see ./ports.ts.
// Follows docs/design/ux/auth-flows.md §4.1 and the visual auth.md §3: Continue with Google, email and password with paste and
// password managers allowed (WCAG 3.3.8), errors from the deck by AuthErrorKind, never Supabase's own text.
import type { AuthErrorKind } from "../auth/index.ts";
import { h, nextId } from "../ui/dom.ts";
import { ta } from "./copy.ts";
import type { AuthModule } from "./ports.ts";

export interface SignInViewOptions {
  readonly auth: AuthModule;
  /** "h1" on the page, "h2" in a card, null inside a dialog that already has a title. */
  readonly heading: "h1" | "h2" | null;
  readonly intro: string | null;
  /** Same-origin path Google returns to. */
  readonly next: string;
  onSignedIn(): void;
}

export interface SignInView {
  readonly element: HTMLElement;
  focus(): void;
}

const ERROR_KEY: Partial<Record<AuthErrorKind, string>> = {
  invalid_credentials: "auth.error.signInFailed",
  email_not_confirmed: "auth.error.emailNotConfirmed",
  rate_limited: "auth.error.rateLimited",
  offline: "auth.error.offline",
  unavailable: "auth.unavailable.body",
  not_configured: "auth.unavailable.body",
  provider_cancelled: "auth.google.cancelled",
  provider_failed: "auth.google.failed",
};

export function mountSignInView(opts: SignInViewOptions): SignInView {
  const emailId = nextId("signin-email");
  const passwordId = nextId("signin-password");
  const errorId = nextId("signin-error");
  const title = opts.heading ? h(opts.heading, { tabindex: "-1" }, ta("auth.signIn.title")) : null;
  const google = h("button", { class: "btn-google btn--block", type: "button" }, ta("auth.google.button"));
  const email = h("input", { class: "input", id: emailId, type: "email", name: "email", autocomplete: "email", inputmode: "email", spellcheck: "false" });
  const password = h("input", { class: "input", id: passwordId, type: "password", name: "password", autocomplete: "current-password" });
  const error = h("p", { class: "field__error", id: errorId, role: "alert" });
  const status = h("p", { class: "auth-status", role: "status" });
  const submit = h("button", { class: "btn btn--primary btn--block", type: "submit" }, ta("auth.action.signIn"));
  const form = h(
    "form",
    { class: "stack", novalidate: true },
    h("div", { class: "field" }, h("label", { class: "field__label", for: emailId }, ta("auth.field.email")), email),
    h("div", { class: "field" }, h("label", { class: "field__label", for: passwordId }, ta("auth.field.password")), password),
    error,
    status,
    submit,
  );
  const element = h("div", { class: "stack" }, title, opts.intro ? h("p", {}, opts.intro) : null, google, h("p", { class: "divider-or" }, ta("auth.divider.or")), form);

  let busy = false;
  const showError = (key: string, field: HTMLInputElement | null) => {
    error.textContent = ta(key);
    for (const f of [email, password]) {
      f.removeAttribute("aria-invalid");
      f.removeAttribute("aria-describedby");
    }
    if (field) {
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", errorId);
      field.focus();
    }
  };

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (busy) return;
    if (email.value.trim() === "") return showError("auth.error.emailRequired", email);
    if (password.value === "") return showError("auth.error.passwordRequired", password);
    error.textContent = "";
    busy = true;
    submit.setAttribute("aria-disabled", "true");
    status.textContent = ta("auth.status.signingIn");
    void opts.auth.signInWithPassword(email.value, password.value).then((r) => {
      busy = false;
      submit.removeAttribute("aria-disabled");
      status.textContent = "";
      if (r.ok) {
        password.value = "";
        opts.onSignedIn();
      } else {
        showError(ERROR_KEY[r.error] ?? "auth.error.unknown", r.error === "invalid_credentials" ? password : null);
      }
    });
  });

  google.addEventListener("click", () => {
    if (busy) return;
    busy = true;
    google.setAttribute("aria-busy", "true");
    status.textContent = ta("auth.google.opening");
    void opts.auth.continueWithGoogle(opts.next).then((r) => {
      // Resolves only when Google could not be opened.
      busy = false;
      google.removeAttribute("aria-busy");
      status.textContent = "";
      if (!r.ok) showError(ERROR_KEY[r.error] ?? "auth.google.failed", null);
    });
  });

  return { element, focus: () => (title ?? email).focus() };
}
