// The sign-in view: one component for the Account sheet, the Agents page (inline) and the /auth landing pages (docs/design/visual/auth.md
// section 1). It walks Wren's flows (docs/design/ux/auth-flows.md section 4): sign in, create account, check your email (code first),
// forgot password, new password, sign-up closed. The auth client (src/auth/**) is loaded lazily, on first use.
//
// API (for Otto's console page and for the Account sheet)
//   mountAuthView(options): AuthViewHandle
//   interface AuthViewOptions {
//     host: HTMLElement;                       // the container to fill (a .card.auth-card, a sheet body, ...)
//     placement: "sheet" | "page";             // sheet: headings are h2 and the host owns Close; page: h1, "Back to the forecast", sets document.title
//     heading?: HTMLElement;                   // sheet: the sheet's own title element (the view retitles and focuses it)
//     intro?: "default" | "console";           // default: "You don't need an account to see the forecast." console: "Sign in to open the Agents page."
//     start?: "signin" | "signup" | "newpw-link";   // default signin; newpw-link: the new-password form after a verified recovery link
//     next?: string;                           // same-origin path Google returns to (default: the current path); anything else becomes "/"
//     email?: string;                          // prefill (kept in memory between views; the password never is)
//     notice?: "expired" | "google_cancelled" | "google_failed";   // an alert above the first form
//     onSignedIn?(info: { email: string | null }): void;   // after a password sign-in, or a confirmed sign-up code. Google reloads the page instead.
//     onBack?(): void;                         // "Back to the forecast" (default: go to "/")
//   }
//   interface AuthViewHandle { destroy(): void; focusHeading(): void }
import { PASSWORD_MIN_LENGTH, SIGN_UP_OPEN } from "../../auth/config.ts";
import type { AuthErrorKind } from "../../auth/errors.ts";
import { t, ta } from "../copy.ts";
import { h } from "../dom.ts";
import "./auth.css";
import { alertRegion, backToForecastLink, codeField, describeError, divider, emailField, googleButton, linkButton, looksLikeEmail, passwordField, submitButton, type AlertRegion, type Field } from "./parts.ts";

export interface AuthViewOptions {
  readonly host: HTMLElement;
  readonly placement: "sheet" | "page";
  readonly heading?: HTMLElement;
  readonly intro?: "default" | "console";
  readonly start?: "signin" | "signup" | "newpw-link";
  readonly next?: string;
  readonly email?: string;
  readonly notice?: "expired" | "google_cancelled" | "google_failed";
  readonly onSignedIn?: (info: { email: string | null }) => void;
  readonly onBack?: () => void;
}
export interface AuthViewHandle {
  destroy(): void;
  focusHeading(): void;
}

export type AuthModule = typeof import("../../auth/index.ts");
let authPromise: Promise<AuthModule> | undefined;
export const loadAuth = (): Promise<AuthModule> => (authPromise ??= import("../../auth/index.ts"));

const RESEND_COOLDOWN_S = 60;

type Screen =
  | { name: "signin"; notice?: AuthViewOptions["notice"] }
  | { name: "signup" }
  | { name: "forgot" }
  | { name: "check"; purpose: "signup" | "recovery" }
  | { name: "newpw"; via: "code" | "link" }
  | { name: "done"; via: "code" | "link"; signedOut: boolean }
  | { name: "closed" };

export function mountAuthView(opts: AuthViewOptions): AuthViewHandle {
  const page = opts.placement === "page";
  let email = opts.email ?? "";
  let timer: ReturnType<typeof setInterval> | undefined;
  let destroyed = false;

  const own = opts.heading === undefined;
  const heading = opts.heading ?? h("h1", { tabindex: "-1" });
  heading.setAttribute("tabindex", "-1");
  const body = h("div", { class: "stack" });
  const status = h("p", { class: "auth-status", role: "status" });
  opts.host.replaceChildren(...(own ? [heading] : []), body, status);
  const setStatus = (text: string): void => { status.textContent = text; };

  const goBack = (): void => (opts.onBack ? opts.onBack() : location.assign("/"));
  const focusHeading = (): void => heading.focus({ preventScroll: false });

  // the "Google came back with Back" case: never stuck on "Opening Google…"
  const onPageShow = (e: PageTransitionEvent): void => { if (e.persisted) show({ name: "signin" }); };
  window.addEventListener("pageshow", onPageShow);

  function title(key: string): void {
    heading.textContent = ta(key);
    if (page) document.title = `${ta(key)} · ${t("app.name")}`;
  }

  function show(screen: Screen): void {
    if (destroyed) return;
    clearInterval(timer);
    body.replaceChildren();
    setStatus("");
    switch (screen.name) {
      case "signin": return signIn(screen.notice);
      case "signup": return signUp();
      case "forgot": return forgot();
      case "check": return check(screen.purpose);
      case "newpw": return newPassword(screen.via);
      case "done": return done(screen.via, screen.signedOut);
      case "closed": return closed();
    }
  }

  /** Focus the heading after a view change, but not on the very first render of a sheet (the host focuses its heading). */
  const moved = (): void => focusHeading();

  const fail = (alert: AlertRegion, kind: AuthErrorKind, retry: () => void, extra?: HTMLElement): void => {
    const d = describeError(kind);
    const actions: HTMLElement[] = [];
    if (d.retry) {
      const again = h("button", { class: "btn", type: "button" }, t("action.tryAgain"));
      again.addEventListener("click", retry);
      actions.push(again);
    }
    if (extra) actions.push(extra);
    alert.show({ variant: d.variant, icon: d.icon, ...(d.title ? { title: d.title } : {}), text: d.text, actions });
  };

  const intro = (): HTMLElement => h("p", { class: "text-subhead text-secondary mb-0" }, ta(opts.intro === "console" ? "auth.console.signInPrompt" : "auth.account.signedOutIntro"));

  function googleBlock(alert: AlertRegion, retryTarget: () => void): HTMLElement[] {
    const g = googleButton();
    g.el.addEventListener("click", () => {
      if (g.el.getAttribute("aria-busy") === "true") return;
      g.busy(true);
      alert.clear();
      void loadAuth().then(async (auth) => {
        const r = await auth.continueWithGoogle(opts.next ?? location.pathname);
        if (!r.ok) { g.busy(false); fail(alert, r.error, retryTarget); }
        // ok: the page is leaving for Google
      });
    });
    return [g.el, divider()];
  }

  // ── sign in ──
  function signIn(notice?: AuthViewOptions["notice"]): void {
    title("auth.signIn.title");
    const alert = alertRegion();
    const em = emailField(email, true);
    const pw = passwordField("current");
    const submit = submitButton(ta("auth.action.signIn"));
    const form = h("form", { class: "stack", novalidate: true });
    const resendBtn = (): HTMLButtonElement => {
      const b = h("button", { class: "btn", type: "button" }, ta("auth.action.sendAgain"));
      b.addEventListener("click", () => {
        email = em.input.value.trim();
        void loadAuth().then(async (a) => { await a.resendSignUpEmail(email); show({ name: "check", purpose: "signup" }); moved(); });
      });
      return b;
    };
    form.append(
      intro(),
      ...googleBlock(alert, () => form.requestSubmit()),
      em.wrap, pw.wrap,
      linkButton(ta("auth.action.forgotPassword"), () => { email = em.input.value.trim(); show({ name: "forgot" }); moved(); }),
      alert.el, submit.el,
    );
    if (SIGN_UP_OPEN) form.append(linkButton(ta("auth.action.createInstead"), () => { email = em.input.value.trim(); show({ name: "signup" }); moved(); }));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (submit.isBusy()) return;
      alert.clear();
      email = em.input.value.trim();
      const bad = validateEmail(em, email) || validatePasswordPresent(pw);
      if (bad) return;
      submit.busy(ta("auth.status.signingIn"));
      setStatus(ta("auth.status.signingIn"));
      void loadAuth().then(async (auth) => {
        const r = await auth.signInWithPassword(email, pw.input.value);
        submit.busy(null);
        setStatus("");
        if (r.ok) { opts.onSignedIn?.({ email }); return; }
        pw.input.value = "";
        fail(alert, r.error, () => form.requestSubmit(), r.error === "email_not_confirmed" ? resendBtn() : undefined);
      });
    });
    body.append(form);
    if (page) body.append(backToForecastLink());
    if (notice === "expired") alert.show({ variant: "warn", icon: "alert", title: ta("auth.expired.title"), text: ta("auth.expired.body") });
    else if (notice === "google_cancelled") alert.show({ variant: "info", icon: "info", text: ta("auth.google.cancelled") });
    else if (notice === "google_failed") alert.show({ variant: "danger", icon: "alert-octagon", text: ta("auth.google.failed") });
  }

  function validateEmail(f: Field, value: string): boolean {
    f.setError(null);
    if (value === "") { f.setError(ta("auth.error.emailRequired")); f.input.focus(); return true; }
    if (!looksLikeEmail(value)) { f.setError(ta("auth.error.emailInvalid")); f.input.focus(); return true; }
    return false;
  }
  function validatePasswordPresent(f: Field): boolean {
    f.setError(null);
    if (f.input.value === "") { f.setError(ta("auth.error.passwordRequired")); f.input.focus(); return true; }
    return false;
  }
  function validateNewPassword(f: Field): boolean {
    f.setError(null);
    if (f.input.value === "") { f.setError(ta("auth.error.passwordRequired")); f.input.focus(); return true; }
    if (f.input.value.length < PASSWORD_MIN_LENGTH) { f.setError(ta("auth.error.passwordShort", { min: PASSWORD_MIN_LENGTH })); f.input.focus(); return true; }
    return false;
  }
  const weak = (f: Field, v: string): void => { f.setError(v.length < PASSWORD_MIN_LENGTH ? ta("auth.error.passwordShort", { min: PASSWORD_MIN_LENGTH }) : ta("auth.error.passwordWeak")); f.input.focus(); };

  // ── create account ──
  function signUp(): void {
    if (!SIGN_UP_OPEN) return show({ name: "closed" });
    title("auth.signUp.title");
    const alert = alertRegion();
    const em = emailField(email, true);
    const pw = passwordField("new", true);
    const submit = submitButton(ta("auth.action.createAccount"));
    const form = h("form", { class: "stack", novalidate: true });
    form.append(intro(), ...googleBlock(alert, () => form.requestSubmit()), em.wrap, pw.wrap, alert.el, submit.el,
      linkButton(ta("auth.action.signInInstead"), () => { email = em.input.value.trim(); show({ name: "signin" }); moved(); }));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (submit.isBusy()) return;
      alert.clear();
      email = em.input.value.trim();
      if (validateEmail(em, email) || validateNewPassword(pw)) return;
      submit.busy(ta("auth.status.creating"));
      setStatus(ta("auth.status.creating"));
      void loadAuth().then(async (auth) => {
        const value = pw.input.value;
        const r = await auth.signUp(email, value);
        submit.busy(null);
        setStatus("");
        if (r.ok) {
          if (r.signedIn) opts.onSignedIn?.({ email });
          else { show({ name: "check", purpose: "signup" }); moved(); }
          return;
        }
        if (r.error === "signup_disabled") { show({ name: "closed" }); moved(); return; }
        if (r.error === "weak_password") { weak(pw, value); return; }
        fail(alert, r.error, () => form.requestSubmit());
      });
    });
    body.append(form);
    if (page) body.append(backToForecastLink());
  }

  // ── forgot password ──
  function forgot(): void {
    title("auth.forgot.title");
    const alert = alertRegion();
    const em = emailField(email, false);
    const submit = submitButton(ta("auth.action.sendLink"));
    const form = h("form", { class: "stack", novalidate: true });
    form.append(h("p", { class: "text-subhead text-secondary mb-0" }, ta("auth.forgot.intro")), em.wrap, alert.el, submit.el,
      linkButton(ta("auth.action.backToSignIn"), () => { email = em.input.value.trim(); show({ name: "signin" }); moved(); }));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (submit.isBusy()) return;
      alert.clear();
      email = em.input.value.trim();
      if (validateEmail(em, email)) return;
      submit.busy(ta("auth.status.sending"));
      setStatus(ta("auth.status.sending"));
      void loadAuth().then(async (auth) => {
        const r = await auth.requestPasswordReset(email);
        submit.busy(null);
        setStatus("");
        // The same screen whether or not the account exists: success, and Supabase's email rate limit (which is per address and would
        // otherwise tell a person that this address already got an email).
        if (r.ok || r.error === "rate_limited") { show({ name: "check", purpose: "recovery" }); moved(); return; }
        fail(alert, r.error, () => form.requestSubmit());
      });
    });
    body.append(form);
    if (page) body.append(backToForecastLink());
  }

  // ── check your email: the code is the main way, the link in the email is the fallback ──
  function check(purpose: "signup" | "recovery"): void {
    title("auth.checkEmail.title");
    const alert = alertRegion();
    const code = codeField();
    const confirm = submitButton(ta("auth.action.confirmCode"));
    const resend = h("button", { class: "btn", type: "button", "aria-disabled": "true" }, ta("auth.action.sendAgain"));
    const wait = h("p", { class: "field__hint mb-0" }, ta("auth.checkEmail.resendWait", { seconds: RESEND_COOLDOWN_S }));
    const startCooldown = (): void => {
      resend.setAttribute("aria-disabled", "true");
      wait.textContent = ta("auth.checkEmail.resendWait", { seconds: RESEND_COOLDOWN_S });
      let left = RESEND_COOLDOWN_S;
      clearInterval(timer);
      timer = setInterval(() => { // counts silently: the text stays put and nothing is announced every second
        left -= 1;
        if (left > 0) return;
        clearInterval(timer);
        resend.removeAttribute("aria-disabled");
        wait.textContent = ta("auth.checkEmail.resendReady");
        setStatus(ta("auth.checkEmail.resendReady"));
      }, 1000);
    };
    resend.addEventListener("click", () => {
      if (resend.getAttribute("aria-disabled") === "true") return;
      resend.setAttribute("aria-disabled", "true");
      void loadAuth().then(async (auth) => {
        const r = purpose === "signup" ? await auth.resendSignUpEmail(email) : await auth.requestPasswordReset(email);
        if (r.ok) { setStatus(ta("auth.checkEmail.resent")); startCooldown(); } else { resend.removeAttribute("aria-disabled"); fail(alert, r.error, () => resend.click()); }
      });
    });
    const form = h("form", { class: "stack", novalidate: true });
    form.append(
      h("p", { class: "mb-0" }, ta(purpose === "signup" ? "auth.checkEmail.signUp" : "auth.checkEmail.reset", { email })),
      code.wrap, alert.el, confirm.el,
      h("div", { class: "banner__actions" }, resend, h("button", { class: "btn", type: "button" }, ta("auth.action.useOtherEmail"))),
      wait,
      h("p", { class: "text-subhead text-secondary mb-0" }, ta("auth.checkEmail.timing")),
      ...(purpose === "signup" ? [h("p", { class: "text-subhead text-secondary mb-0" }, ta("auth.checkEmail.nothing"))] : []),
    );
    const other = form.querySelector<HTMLButtonElement>(".banner__actions .btn:last-child");
    other?.addEventListener("click", () => { show({ name: purpose === "signup" ? "signup" : "forgot" }); moved(); });
    if (purpose === "recovery") form.append(linkButton(ta("auth.action.backToSignIn"), () => { show({ name: "signin" }); moved(); }));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (confirm.isBusy()) return;
      alert.clear();
      code.setError(null);
      if (code.input.value.trim() === "") { code.setError(ta("auth.error.codeInvalid")); code.input.focus(); return; }
      confirm.busy(ta("auth.status.sending"));
      setStatus(ta("auth.status.sending"));
      void loadAuth().then(async (auth) => {
        const r = await auth.verifyEmailCode(email, code.input.value, purpose);
        confirm.busy(null);
        setStatus("");
        if (r.ok) {
          if (purpose === "signup") opts.onSignedIn?.({ email });
          else { show({ name: "newpw", via: "code" }); moved(); }
          return;
        }
        if (r.error === "expired_or_invalid") { code.setError(ta("auth.error.codeInvalid")); code.input.focus(); return; }
        fail(alert, r.error, () => form.requestSubmit());
      });
    });
    body.append(form);
    startCooldown();
  }

  // ── set a new password (after a good code, or a verified link) ──
  function newPassword(via: "code" | "link"): void {
    title("auth.recovery.title");
    const alert = alertRegion();
    const pw = passwordField("new", true);
    const submit = submitButton(ta("auth.action.saveNewPassword"));
    const form = h("form", { class: "stack", novalidate: true });
    form.append(pw.wrap, alert.el, submit.el);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (submit.isBusy()) return;
      alert.clear();
      if (validateNewPassword(pw)) return;
      const value = pw.input.value;
      submit.busy(ta("auth.status.saving"));
      setStatus(ta("auth.status.saving"));
      void loadAuth().then(async (auth) => {
        const r = await auth.setNewPassword(value, via);
        submit.busy(null);
        setStatus("");
        if (r.ok) { show({ name: "done", via, signedOut: r.signedOut }); moved(); return; }
        if (r.error === "weak_password") { weak(pw, value); return; }
        if (r.error === "same_password") { pw.setError(ta("auth.error.passwordSame")); pw.input.focus(); return; }
        if (r.error === "session_missing" || r.error === "expired_or_invalid") { show({ name: "signin", notice: "expired" }); moved(); return; }
        fail(alert, r.error, () => form.requestSubmit());
      });
    });
    body.append(form);
  }

  function done(via: "code" | "link", signedOut: boolean): void {
    heading.textContent = ta(via === "link" ? "auth.recovery.doneLink" : "auth.recovery.done");
    if (page) document.title = `${heading.textContent} · ${t("app.name")}`;
    const back = h("button", { class: "btn btn--block", type: "button" }, ta("auth.action.backToForecast"));
    back.addEventListener("click", goBack);
    if (via === "link" || signedOut) {
      const signIn = h("button", { class: "btn btn--primary btn--block", type: "button" }, ta("auth.action.signIn"));
      signIn.addEventListener("click", () => { show({ name: "signin" }); moved(); });
      body.append(signIn, back);
    } else {
      body.append(back);
    }
  }

  function closed(): void {
    title("auth.signUp.closed.title");
    const signIn = h("button", { class: "btn btn--primary btn--block", type: "button" }, ta("auth.action.signInInstead"));
    signIn.addEventListener("click", () => { show({ name: "signin" }); moved(); });
    const back = h("button", { class: "btn btn--block", type: "button" }, ta("auth.action.backToForecast"));
    back.addEventListener("click", goBack);
    body.append(h("div", { role: "alert", class: "stack" }, h("p", { class: "mb-0" }, ta("auth.signUp.closed.body"))), signIn, back);
  }

  show(opts.start === "signup" ? { name: "signup" } : opts.start === "newpw-link" ? { name: "newpw", via: "link" } : { name: "signin", ...(opts.notice ? { notice: opts.notice } : {}) });
  if (page) focusHeading();

  return {
    destroy() {
      destroyed = true;
      clearInterval(timer);
      window.removeEventListener("pageshow", onPageShow);
    },
    focusHeading,
  };
}
