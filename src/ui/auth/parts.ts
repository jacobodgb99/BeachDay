// Building blocks for the sign-in screens (docs/design/visual/auth.md, docs/design/ux/auth-flows.md section 3). Every string is text
// from src/copy/auth.en.json via ta(); every node is built with createElement. Paste is never blocked, nothing sets autocomplete="off".
import type { AuthErrorKind } from "../../auth/errors.ts";
import { PASSWORD_MIN_LENGTH } from "../../auth/config.ts";
import { t, ta } from "../copy.ts";
import { h, icon, nextId } from "../dom.ts";
import googleG from "../assets/google-g.svg?no-inline";

export interface Field {
  readonly wrap: HTMLElement;
  readonly input: HTMLInputElement;
  /** Show (text) or clear (null) the error under the field: icon + text, aria-invalid, aria-describedby. */
  setError(text: string | null): void;
}

interface FieldOptions {
  readonly label: string;
  readonly type: "email" | "password" | "text";
  readonly autocomplete: string;
  readonly hint?: string;
  readonly value?: string;
  readonly inputClass?: string;
  readonly inputmode?: string;
  readonly showPassword?: boolean;
}

export function field(o: FieldOptions): Field {
  const id = nextId("f");
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const input = h("input", {
    id, class: o.inputClass ? `input ${o.inputClass}` : "input", type: o.type, name: o.type === "password" ? "password" : o.type === "email" ? "email" : "code",
    autocomplete: o.autocomplete, inputmode: o.inputmode, value: o.value ?? "",
    autocapitalize: o.type === "password" || o.type === "text" || o.type === "email" ? "none" : null,
    spellcheck: "false",
  });
  input.value = o.value ?? "";
  const label = h("label", { class: "field__label", for: id }, o.label);
  const error = h("p", { class: "field__error", id: errorId, hidden: true });
  const hint = o.hint ? h("p", { class: "field__hint", id: hintId }, o.hint) : null;
  const wrap = h("div", { class: "field" }, label);
  if (o.showPassword) {
    const toggle = h("button", { class: "btn btn--quiet", type: "button" }, ta("auth.field.showPassword"));
    toggle.addEventListener("click", () => {
      const showing = input.type === "text";
      input.type = showing ? "password" : "text"; // the label carries the state; no aria-pressed
      toggle.textContent = ta(showing ? "auth.field.showPassword" : "auth.field.hidePassword");
    });
    wrap.append(h("div", { class: "field__row" }, input, toggle));
  } else {
    wrap.append(input);
  }
  if (hint) wrap.append(hint);
  wrap.append(error);
  const describe = (withError: boolean) => {
    const ids = [hint ? hintId : null, withError ? errorId : null].filter((x): x is string => x !== null);
    if (ids.length > 0) input.setAttribute("aria-describedby", ids.join(" "));
    else input.removeAttribute("aria-describedby");
  };
  describe(false);
  return {
    wrap, input,
    setError(text) {
      error.replaceChildren();
      if (text === null) {
        error.hidden = true;
        input.removeAttribute("aria-invalid");
        describe(false);
        return;
      }
      error.append(icon("alert", "icon--sm"), h("span", {}, text));
      error.hidden = false;
      input.setAttribute("aria-invalid", "true");
      describe(true);
    },
  };
}

export const emailField = (value: string, forPasswordForm: boolean): Field =>
  field({ label: ta("auth.field.email"), type: "email", autocomplete: forPasswordForm ? "username" : "email", inputmode: "email", value });

export const passwordField = (mode: "current" | "new", withHint = false): Field =>
  field({
    label: ta(mode === "new" ? "auth.field.newPassword" : "auth.field.password"), type: "password",
    autocomplete: mode === "new" ? "new-password" : "current-password", showPassword: true,
    ...(withHint ? { hint: ta("auth.hint.passwordLength", { min: PASSWORD_MIN_LENGTH }) } : {}),
  });

export const codeField = (): Field =>
  field({ label: ta("auth.field.code"), type: "text", autocomplete: "one-time-code", inputClass: "input--code", hint: ta("auth.checkEmail.codeHint") });

/** One role="alert" region per view, in the DOM before it fills. */
export interface AlertRegion {
  readonly el: HTMLElement;
  show(o: { variant: "danger" | "warn" | "info"; icon: string; title?: string; text: string; actions?: readonly HTMLElement[] }): void;
  clear(): void;
}
export function alertRegion(): AlertRegion {
  const el = h("div", { class: "auth-alert", role: "alert" });
  return {
    el,
    show(o) {
      const body = h("div", { class: "banner__body" }, o.title ? h("p", { class: "banner__title" }, o.title) : null, h("p", { class: "banner__text" }, o.text));
      if (o.actions && o.actions.length > 0) body.append(h("div", { class: "banner__actions" }, ...o.actions));
      el.replaceChildren(h("div", { class: `banner banner--${o.variant}` }, icon(o.icon, "banner__icon"), body));
    },
    clear() {
      el.replaceChildren();
    },
  };
}

/** What an AuthErrorKind says. Never Supabase's own text. Kinds a screen handles itself (codes, links, weak password) fall back to "unknown". */
export function describeError(kind: AuthErrorKind): { variant: "danger" | "warn" | "info"; icon: string; title?: string; text: string; retry?: boolean } {
  switch (kind) {
    case "invalid_credentials": return { variant: "danger", icon: "alert-octagon", text: ta("auth.error.signInFailed") };
    case "email_not_confirmed": return { variant: "warn", icon: "alert", text: ta("auth.error.emailNotConfirmed") };
    case "rate_limited": return { variant: "danger", icon: "alert-octagon", text: ta("auth.error.rateLimited") };
    case "offline": return { variant: "info", icon: "wifi-off", text: ta("auth.error.offline") };
    case "unavailable":
    case "not_configured": return { variant: "danger", icon: "alert-octagon", title: ta("auth.unavailable.title"), text: ta("auth.unavailable.body"), retry: true };
    case "provider_cancelled": return { variant: "info", icon: "info", text: ta("auth.google.cancelled") };
    case "provider_failed": return { variant: "danger", icon: "alert-octagon", text: ta("auth.google.failed") };
    default: return { variant: "danger", icon: "alert-octagon", text: ta("auth.error.unknown") };
  }
}

/** A submit or block button that keeps its place while busy (aria-disabled, never disabled, so focus is not lost). */
export interface BusyButton {
  readonly el: HTMLButtonElement;
  busy(text: string | null): void;
  isBusy(): boolean;
}
export function submitButton(label: string, opts: { primary?: boolean; type?: "submit" | "button" } = {}): BusyButton {
  const el = h("button", { class: `btn ${opts.primary === false ? "" : "btn--primary"} btn--block`.replace("  ", " "), type: opts.type ?? "submit" }, label);
  return {
    el,
    busy(text) {
      if (text === null) {
        el.removeAttribute("aria-disabled");
        el.removeAttribute("aria-busy");
        el.textContent = label;
      } else {
        el.setAttribute("aria-disabled", "true");
        el.setAttribute("aria-busy", "true");
        el.textContent = text;
      }
    },
    isBusy: () => el.getAttribute("aria-disabled") === "true",
  };
}

/** Continue with Google: our own button, Google's colours, the self-hosted G (docs/design/visual/auth.md section 2). */
export function googleButton(): { el: HTMLButtonElement; busy(on: boolean): void } {
  const label = h("span", {}, ta("auth.google.button"));
  const el = h("button", { class: "btn-google", type: "button" }, h("img", { class: "btn-google__icon", src: googleG, alt: "", width: 20, height: 20 }), label);
  return {
    el,
    busy(on) {
      if (on) el.setAttribute("aria-busy", "true");
      else el.removeAttribute("aria-busy");
      label.textContent = ta(on ? "auth.google.opening" : "auth.google.button");
    },
  };
}

export const divider = (): HTMLElement => h("p", { class: "divider-or", "aria-hidden": "true" }, ta("auth.divider.or"));
export const linkButton = (label: string, onClick: () => void): HTMLButtonElement => {
  const b = h("button", { class: "btn btn--quiet link-action", type: "button" }, label);
  b.addEventListener("click", onClick);
  return b;
};
export const backToForecastLink = (block = false): HTMLAnchorElement => h("a", { class: block ? "btn btn--block" : "link-action", href: "/" }, t("nav.backToForecast"));

export const looksLikeEmail = (v: string): boolean => /^\S+@\S+\.\S+$/.test(v.trim());
