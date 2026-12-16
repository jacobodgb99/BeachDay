// The forecast screen. Renders from the store; every piece of data text goes in with textContent (src/ui/dom.ts); no HTML strings.
// Layout and states: docs/design/visual/forecast.md and docs/design/ux/forecast-flows.md. Classes come from src/ui/tokens.css.
import { distanceKm, isStale } from "../../api/openMeteo.ts";
import type { Beach, BeachForecast, ScoreResult } from "../../types/forecast.ts";
import { t } from "../copy.ts";
import { h, icon, nextId, svgEl } from "../dom.ts";
import { agoText, bestWindowText, dayName, monthDayOf, weekdayShortOf, hourLabel, windowEndLabel } from "../format.ts";
import { externalLink } from "../links.ts";
import { openAboutSheet } from "./about-sheet.ts";
import { mountInstallCard } from "./install.ts";
import { buildModel, type DayEntry, type ForecastModel } from "./model.ts";
import { advisoryViews, reasonLines, weatherIcon } from "./reasons.ts";
import { chooseBeach, currentBeach, getState, load, loadBeachList, selectDate, subscribe, type ForecastState } from "./store.ts";
import "./forecast.css";

const STALE_AFTER_MS = 3 * 60 * 60 * 1000;
const COUNTY_ORDER = ["Miami-Dade", "Broward", "Palm Beach", "Monroe", "Collier"];
const prefersReducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;
const scoreClass = (label: string): string => `score--${label.toLowerCase()}`;

/** Fills <main>. Focuses the picker on a first run (no beach remembered), so there is an obvious place to start. */
export function mountForecast(main: HTMLElement): void {
  // ── permanent parts (built once, so focus and the live region survive every update) ──
  const heading = h("h1", { class: "sr-only" }, t("app.name"));
  const select = h("select", { id: "beach", class: "select", disabled: true });
  const locate = h("button", { class: "btn btn--quiet", type: "button" }, t("beach.pick.location"));
  const locateNote = h("p", { class: "field__hint mb-0", role: "status" });
  // Once a beach is chosen the picker folds into one 44 pt button (the beach name and a chevron), so the verdict comes first.
  const currentName = h("span", { class: "picker__name" });
  const current = h("button", { class: "btn picker__current", type: "button", "aria-expanded": "false", hidden: true }, currentName, icon("chevron-down"));
  const field = h("div", { class: "picker__field" }, h("label", { class: "picker__label", for: "beach" }, t("beach.pick.title")), select);
  const picker = h("div", { class: "card picker" }, current, field);
  if ("geolocation" in navigator) field.append(locate, locateNote);
  let expanded = false;
  let focusedFirstRun = false;

  const status = h("span", { class: "forecast-status", role: "status" });
  const staleChip = h("span", { class: "chip", hidden: true }, icon("alert", "icon--sm"), t("status.stale"));
  const refresh = h("button", { class: "btn btn--quiet", type: "button", "aria-label": t("header.refresh.a11y"), hidden: true }, icon("refresh"), t("header.refresh"));
  const statusRow = h("div", { class: "cluster cluster--between" }, h("div", { class: "cluster" }, status, staleChip), refresh);

  const cardSlot = h("div", { class: "stack" });
  const stripSlot = h("div", {});
  const detailsSlot = h("div", {});
  const hourly = h("details", { class: "card hourly", hidden: true }, h("summary", {}, h("span", {}, t("hourly.title")), icon("chevron-down")));
  const hourlyBody = h("div", { class: "hourly__body" });
  hourly.append(hourlyBody);
  const installSlot = h("div", {});
  main.append(heading, picker, statusRow, cardSlot, stripSlot, detailsSlot, hourly, installSlot);

  let model: ForecastModel | null = null;
  let stripSig = "";
  let cardSig = "";
  let chipButtons: Map<string, HTMLButtonElement> = new Map();
  const install = mountInstallCard(installSlot, () => getState().forecast !== null);

  // ── picker ──
  function fillOptions(beaches: readonly Beach[]): void {
    const groups = new Map<string, Beach[]>();
    for (const b of beaches) groups.set(b.county, [...(groups.get(b.county) ?? []), b]);
    const counties = [...groups.keys()].sort((a, b) => {
      const ia = COUNTY_ORDER.indexOf(a);
      const ib = COUNTY_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    select.replaceChildren(h("option", { value: "" }, t("beach.pick.sheetTitle")));
    for (const county of counties) {
      select.append(h("optgroup", { label: county }, ...(groups.get(county) ?? []).map((b) => h("option", { value: b.id }, b.name))));
    }
  }
  select.addEventListener("change", () => {
    chooseBeach(select.value);
    if (select.value !== "") {
      expanded = false;
      render();
      current.focus();
    }
  });
  current.addEventListener("click", () => {
    expanded = true;
    render();
    select.focus();
  });
  refresh.addEventListener("click", () => void load(true));

  locate.addEventListener("click", () => {
    const beaches = getState().beaches;
    if (!beaches) return;
    locateNote.textContent = t("beach.pick.locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        let best: Beach | null = null;
        let bestKm = Infinity;
        for (const b of beaches) {
          const km = distanceKm(pos.coords.latitude, pos.coords.longitude, b.lat, b.lon);
          if (km < bestKm) { best = b; bestKm = km; }
        }
        if (best === null || bestKm > 96.5) locateNote.textContent = t("beach.pick.locationFar"); // about 60 miles
        else {
          locateNote.textContent = "";
          chooseBeach(best.id);
          expanded = false;
          render();
          current.focus();
        }
      },
      (err) => { locateNote.textContent = t(err.code === err.PERMISSION_DENIED ? "beach.pick.locationDenied" : "beach.pick.locationFailed"); },
      { timeout: 10_000, maximumAge: 600_000 },
    );
  });

  // ── pieces ──
  const skeleton = (): HTMLElement =>
    h("div", { class: "card score-card", "aria-hidden": "true" },
      h("div", { class: "skeleton skeleton--ring" }),
      h("div", { class: "stack stack--tight" }, h("div", { class: "skeleton skeleton--line w-60" }), h("div", { class: "skeleton skeleton--line w-40" }), h("div", { class: "skeleton skeleton--line w-50" })));

  const skeletonStrip = (): HTMLElement =>
    h("ul", { class: "day-strip", "aria-hidden": "true" }, ...Array.from({ length: 5 }, () => h("li", {}, h("div", { class: "skeleton skeleton--chip" }))));

  function errorCard(titleKey: string, bodyKey: string, onRetry: () => void): HTMLElement {
    const retry = h("button", { class: "btn btn--primary", type: "button" }, t("action.tryAgain"));
    retry.addEventListener("click", onRetry);
    return h("div", { class: "card" }, h("div", { class: "banner banner--danger", role: "alert" }, icon("alert-octagon", "banner__icon"),
      h("div", { class: "banner__body" }, h("p", { class: "banner__title" }, t(titleKey)), h("p", { class: "banner__text" }, t(bodyKey)), h("div", { class: "banner__actions" }, retry))));
  }

  function ring(result: ScoreResult | null): SVGSVGElement {
    const svg = svgEl("svg", { viewBox: "0 0 120 120", "aria-hidden": "true", focusable: "false" }, svgEl("circle", { class: "score-ring__track", cx: 60, cy: 60, r: 52 }));
    if (result) svg.append(svgEl("circle", { class: "score-ring__arc", cx: 60, cy: 60, r: 52, pathLength: 100, "stroke-dasharray": `${result.score} 100`, transform: "rotate(-90 60 60)" }));
    return svg;
  }

  function scoreCard(entry: DayEntry, m: ForecastModel, isDefault: boolean): HTMLElement {
    const result = entry.score.result;
    const name = dayName(entry.date, m.today);
    const dateText = entry.date === m.today || dayName(entry.date, m.today) === t("day.tomorrow") ? `${weekdayShortOf(entry.date)} ${monthDayOf(entry.date)}` : monthDayOf(entry.date);
    const label = h("h2", { class: "score-card__label" }, result ? result.label : t("score.none"));
    if (result) label.setAttribute("aria-label", t("score.a11y", { verdict: result.label, score: result.score }));
    const about = h("button", { class: "btn btn--quiet", type: "button" }, t("about.link"));
    about.addEventListener("click", () => openAboutSheet(about));
    const text = h("div", {}, label,
      h("p", { class: "score-card__window" }, result ? bestWindowText(result.bestWindow.start, result.bestWindow.end) : t("window.none")),
      h("p", { class: "score-card__meta" }, t("day.dateLine", { day: name, date: dateText })),
      m.afterHours && isDefault ? h("p", { class: "score-card__meta" }, t("day.afterHours")) : null,
      about);
    const card = h("section", { class: `card score-card ${result ? scoreClass(result.label) : ""}`, "aria-labelledby": "score-title" },
      h("div", { class: "score-ring", "aria-hidden": "true" }, ring(result),
        h("div", { class: "score-ring__center" }, h("span", { class: "score-ring__value" }, result ? String(result.score) : "—"), result ? h("span", { class: "score-ring__unit" }, t("score.outOf")) : null)),
      text);
    label.id = "score-title";
    return card;
  }

  function advisoriesBlock(result: ScoreResult): HTMLElement | null {
    const views = advisoryViews(result.advisories);
    if (views.length === 0) return null;
    return h("ul", { class: "plain-list" }, ...views.map((v) =>
      h("li", {}, h("div", { class: `banner banner--${v.variant}` }, icon(v.icon, "banner__icon"),
        h("div", { class: "banner__body" }, h("p", { class: "banner__title" }, v.title), h("p", { class: "banner__text" }, v.body))))));
  }

  function reasonsBlock(result: ScoreResult): HTMLElement | null {
    const lines = reasonLines(result);
    if (lines.length === 0) return null;
    return h("section", { class: "card stack stack--tight", "aria-labelledby": "reasons-title" },
      h("h2", { class: "text-headline mb-0", id: "reasons-title" }, t("reasons.title")),
      h("ul", { class: "reasons" }, ...lines.map((l) => h("li", {}, icon(l.icon), h("span", {}, l.text)))));
  }

  function chip(entry: DayEntry, m: ForecastModel): HTMLButtonElement {
    const result = entry.score.result;
    const long = dayName(entry.date, m.today, "long");
    const aria = result
      ? t("days.row.a11y", { day: long, verdict: result.label, score: result.score, start: hourLabel(result.bestWindow.start), end: windowEndLabel(result.bestWindow.end) })
      : t("days.row.noScore.a11y", { day: long });
    const descId = nextId("day-desc");
    const bar = svgEl("svg", { class: "day-chip__bar", viewBox: "0 0 100 8", preserveAspectRatio: "none", "aria-hidden": "true", focusable: "false" },
      svgEl("rect", { class: "day-chip__bar-track", width: 100, height: 8, rx: 4 }),
      result ? svgEl("rect", { class: "day-chip__bar-fill", width: result.score, height: 8, rx: 4 }) : null);
    const button = h("button", { class: `day-chip ${result ? scoreClass(result.label) : ""}`, type: "button", "aria-pressed": "false", "aria-describedby": descId },
      h("span", { class: "day-chip__dow" }, dayName(entry.date, m.today, "short")),
      h("span", { class: "day-chip__date" }, monthDayOf(entry.date)),
      icon(weatherIcon(entry.day.code)),
      h("span", { class: "day-chip__score" }, result ? String(result.score) : "—"),
      bar,
      h("span", { class: "day-chip__label" }, result ? result.label : t("score.none")),
      // The accessible name is the visible text (WCAG 2.5.3); the full sentence is its description.
      h("span", { hidden: true, id: descId }, aria));
    button.addEventListener("click", () => {
      selectDate(entry.date);
      const announce = document.getElementById("announce");
      if (announce) announce.textContent = aria;
      button.scrollIntoView({ inline: "nearest", block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    });
    return button;
  }

  function strip(m: ForecastModel): HTMLElement {
    chipButtons = new Map();
    const list = h("ul", { class: "day-strip", id: "day-strip" });
    for (const e of m.entries) {
      const b = chip(e, m);
      chipButtons.set(e.date, b);
      list.append(h("li", {}, b));
    }
    const mk = (key: string, name: string, dir: -1 | 1) => {
      const b = h("button", { class: "btn btn--icon", type: "button", "aria-label": t(key), "aria-controls": "day-strip" }, icon(name));
      b.addEventListener("click", () => {
        if (b.getAttribute("aria-disabled") === "true") return;
        const first = list.querySelector("li");
        list.scrollBy({ left: dir * ((first?.getBoundingClientRect().width ?? 100) + 8), behavior: prefersReducedMotion() ? "auto" : "smooth" });
      });
      return b;
    };
    const prev = mk("days.earlier", "chevron-left", -1);
    const next = mk("days.later", "chevron-right", 1);
    const syncEnds = () => {
      const max = list.scrollWidth - list.clientWidth - 2;
      prev.setAttribute("aria-disabled", String(list.scrollLeft <= 2));
      next.setAttribute("aria-disabled", String(list.scrollLeft >= max));
    };
    list.addEventListener("scroll", syncEnds, { passive: true });
    requestAnimationFrame(syncEnds);
    return h("section", { class: "stack stack--tight", "aria-labelledby": "days-title" },
      h("div", { class: "cluster cluster--between" }, h("h2", { class: "text-title-2 mb-0", id: "days-title" }, t("days.title")), h("div", { class: "cluster" }, prev, next)),
      h("div", { class: "day-strip-wrap" }, list));
  }

  function details(beach: Beach, result: ScoreResult | null): HTMLElement {
    return h("section", { class: "card stack stack--tight" },
      h("p", { class: "note-line mb-0" }, icon("info"), h("span", {}, t("notice.flags"))),
      externalLink(t("link.rip"), beach.nwsSurfZoneUrl, { class: "btn btn--block link-external", icon: true, exactName: true }),
      h("p", { class: "text-subhead mb-0" }, t("notice.scoreMeaning")),
      result?.marineUsed ? h("p", { class: "text-footnote text-secondary mb-0" }, t("marine.source")) : null,
      h("p", { class: "attribution" },
        externalLink(t("attribution"), t("attribution.url")), " · ", externalLink(t("attribution.license"), t("attribution.license.url")), " · ", t("attribution.note")));
  }

  // hourly details are built the first time the disclosure opens (the chart code loads then)
  let hourlyFor = "";
  async function fillHourly(): Promise<void> {
    if (!hourly.open || !model) return;
    const s = getState();
    const m = model;
    const date = s.selectedDate ?? m.defaultDate;
    const entry = m.entries.find((e) => e.date === date);
    if (!entry || !entry.score.result) return;
    const key = `${s.forecast?.fetchedAt}|${date}`;
    if (key === hourlyFor) return;
    hourlyFor = key;
    const { renderHourly } = await import("./chart.ts");
    hourlyBody.replaceChildren(renderHourly(entry.day, entry.score, dayName(entry.date, m.today)));
  }
  hourly.addEventListener("toggle", () => void fillHourly());

  // ── render ──
  function statusText(s: ForecastState, forecast: BeachForecast | null, now: number): string {
    if (s.beachId === null) return "";
    if (forecast === null) return s.loading ? (s.slow ? t("status.slow") : t("status.loading")) : "";
    if (s.loading) return t("status.updating");
    const ago = agoText(forecast.fetchedAt, now);
    if (!s.online) return t("status.offline", { ago });
    if (s.errorKind !== null) return t(s.errorKind === "network" ? "error.openmeteo.network.status" : `error.openmeteo.${s.errorKind}.status`);
    if (s.justRefreshed) return t("status.refreshed");
    return t("status.updated", { ago });
  }

  function render(): void {
    const s = getState();
    const now = Date.now();
    const beach = currentBeach();
    const forecast = s.forecast;

    // picker
    if (s.beaches && select.options.length <= 1) fillOptions(s.beaches);
    select.disabled = s.beaches === null;
    if (select.value !== (s.beachId ?? "")) select.value = s.beachId ?? "";
    const collapsed = beach !== null && !expanded;
    current.hidden = !collapsed;
    field.hidden = collapsed;
    current.setAttribute("aria-expanded", "false");
    if (beach) {
      currentName.textContent = beach.name;
      current.setAttribute("aria-label", t("beach.change.a11y", { beach: beach.name }));
    }
    // First run: the select can take focus only once it is enabled (a disabled control ignores focus()).
    if (!focusedFirstRun && s.beaches !== null && s.beachId === null && !select.disabled) {
      focusedFirstRun = true;
      if (document.activeElement === null || document.activeElement === document.body) select.focus({ preventScroll: true });
    }
    heading.textContent = beach ? beach.name : t("app.name");

    // status line (the one live region)
    const text = statusText(s, forecast, now);
    if (status.textContent !== text) status.textContent = text;
    refresh.hidden = beach === null;
    refresh.setAttribute("aria-busy", String(s.loading));
    staleChip.hidden = !(forecast && isStale(forecast, now, STALE_AFTER_MS));

    // which view
    const visible = forecast ? (model = buildModel(forecast, now)) : (model = null);
    const hasDays = visible !== null && visible.entries.length > 0;
    const sSig = hasDays && forecast ? `${forecast.beachId}|${forecast.fetchedAt}|${visible.today}` : s.beachesFailed ? "failed" : "";

    let mode: string;
    if (s.beachesFailed) mode = "beaches-failed";
    else if (s.beaches === null) mode = "beaches-loading";
    else if (beach === null) mode = "first-run";
    else if (hasDays) mode = "forecast";
    else if (s.errorKind !== null && !s.loading) mode = `error-${s.errorKind}-${s.online}`;
    else mode = "loading";

    const nextStripSig = `${mode}|${sSig}`;
    const nextCardSig = `${nextStripSig}|${s.selectedDate ?? ""}`;

    if (nextCardSig !== cardSig || nextStripSig !== stripSig) {
      const stripChanged = nextStripSig !== stripSig;
      stripSig = nextStripSig;
      cardSig = nextCardSig;
      cardSlot.replaceChildren();
      if (stripChanged) { stripSlot.replaceChildren(); detailsSlot.replaceChildren(); }
      hourly.hidden = true;

      if (mode === "beaches-failed") {
        cardSlot.append(errorCard("error.noCache.title", "beach.pick.loadFailed", () => void loadBeachList()));
      } else if (mode === "first-run") {
        cardSlot.append(h("div", { class: "card stack stack--tight text-center" }, icon("wave", "icon--lg"), h("h2", { class: "text-title-2 mb-0" }, t("app.tagline")), h("p", { class: "mb-0" }, t("beach.pick.intro"))));
      } else if (mode === "beaches-loading" || mode === "loading") {
        cardSlot.append(skeleton());
        if (stripChanged) stripSlot.append(skeletonStrip());
      } else if (mode.startsWith("error-")) {
        const offline = s.errorKind === "network" && !s.online;
        cardSlot.append(offline
          ? errorCard("offline.title", "offline.body", () => void load(true))
          : errorCard("error.noCache.title", `error.openmeteo.${s.errorKind ?? "network"}.body`, () => void load(true)));
      } else if (visible && forecast && beach) {
        const date = s.selectedDate ?? visible.defaultDate;
        const entry = visible.entries.find((e) => e.date === date) ?? visible.entries[0];
        if (entry) {
          const result = entry.score.result;
          cardSlot.append(scoreCard(entry, visible, s.selectedDate === null));
          if (result) {
            const adv = advisoriesBlock(result);
            if (adv) cardSlot.append(adv);
            const reasons = reasonsBlock(result);
            if (reasons) cardSlot.append(reasons);
          }
          if (stripChanged) {
            stripSlot.append(strip(visible));
            detailsSlot.append(details(beach, result));
          } else {
            detailsSlot.replaceChildren(details(beach, result));
          }
          for (const [d, b] of chipButtons) b.setAttribute("aria-pressed", String(d === entry.date));
          hourly.hidden = result === null;
          hourlyFor = "";
          void fillHourly();
        }
      }
    }
    install.refresh();
  }

  subscribe(render);
  render();
}
