// Stand-in for the Agents page. It shows nothing from the console until /api/agents answers 200.
import { sb, t, el } from "/shared.js";

const root = document.getElementById("root");
document.getElementById("checking").textContent = t("auth.status.checking");
const screen = (...kids) => { root.replaceChildren(...kids); root.querySelector("h1")?.setAttribute("tabindex", "-1"); root.querySelector("h1")?.focus(); };
const forecastLink = el("a", { href: "/", text: t("auth.action.backToForecast") });

const { data } = await sb.auth.getSession(); // local read; the SERVER decides, this only picks the screen
const session = data.session;
if (!session) {
  screen(el("h1", { text: t("auth.signIn.title") }), el("p", { text: t("auth.console.signInPrompt") }), forecastLink);
} else {
  let res;
  try {
    res = await fetch("/api/agents", { headers: { authorization: `Bearer ${session.access_token}` } });
  } catch {
    res = null;
  }
  if (res?.status === 200) {
    const { agents } = await res.json();
    screen(el("h1", { text: "Agents" }), el("ul", {}, ...agents.map((a) => el("li", { text: a }))));
  } else if (res?.status === 403) {
    screen(el("h1", { text: t("auth.denied.title") }), el("p", { text: t("auth.denied.body", { email: session.user.email }) }), forecastLink,
      el("button", { type: "button", text: t("auth.action.signOut"), onclick: async () => { await sb.auth.signOut({ scope: "local" }); location.reload(); } }));
  } else if (res?.status === 401) {
    await sb.auth.signOut({ scope: "local" });
    screen(el("h1", { text: t("auth.expired.title") }), el("p", { text: t("auth.expired.body") }), forecastLink);
  } else {
    screen(el("h1", { text: t("auth.unavailable.title") }), el("p", { text: t("auth.unavailable.body") }), el("p", { text: t("auth.unavailable.console") }), forecastLink);
  }
}
