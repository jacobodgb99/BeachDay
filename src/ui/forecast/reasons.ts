// Turns the structured score (reasons, advisories) into words from Wren's deck (forecast-flows.md 4.2 and 4.3). Pure: no DOM.
// The score carries no wording; D-002 wording lives in the deck. Nothing here says the water is safe.
import type { Advisory, ScoreFactor, ScoreResult, ScoreReason } from "../../types/forecast.ts";
import { t } from "../copy.ts";
import { hourLabel } from "../format.ts";

export interface ReasonLine {
  readonly icon: string;
  readonly text: string;
}

const REASON_ICON: Readonly<Record<ScoreFactor, string>> = {
  rain: "rain",
  sky: "cloud-sun",
  air: "thermometer",
  wind: "wind",
  waves: "wave",
  water: "drop",
};

const whole = (n: number): number => Math.round(n);
/** {ft}: whole numbers, one decimal below 10 (trailing .0 dropped). */
const feet = (n: number): string => String(n < 10 ? Math.round(n * 10) / 10 : Math.round(n));

function tierOf(subScore: number): "good" | "meh" | "bad" {
  if (subScore >= 0.8) return "good";
  if (subScore >= 0.35) return "meh";
  return "bad";
}

export function reasonText(r: ScoreReason): string {
  const tier = tierOf(r.subScore);
  switch (r.factor) {
    case "rain":
      if (tier === "bad") {
        return r.from === null
          ? t("reason.rain.bad.noTime", { pct: whole(r.value) })
          : t("reason.rain.bad", { pct: whole(r.value), time: hourLabel(r.from) });
      }
      return t(`reason.rain.${tier}`, { pct: whole(r.value) });
    case "sky":
      return t(`reason.sky.${tier}`, { pct: whole(r.value) });
    case "air":
      if (tier === "good") return t("reason.air.good", { f: whole(r.value) });
      return t(r.value > 85 ? "reason.air.hot" : "reason.air.cold", { f: whole(r.value) });
    case "wind":
      return t(`reason.wind.${tier}`, { mph: whole(r.value) });
    case "waves":
      return t(`reason.waves.${tier}`, { ft: feet(r.value) });
    case "water":
      if (tier === "good") return t("reason.water.good", { f: whole(r.value) });
      if (r.value > 86) return t("reason.water.warm", { f: whole(r.value) });
      return t(r.subScore >= 0.35 ? "reason.water.cool" : "reason.water.cold", { f: whole(r.value) });
  }
}

/** At most three lines. A gusts cap goes first and takes one place; thunder and surf caps have their own warning. */
export function reasonLines(result: ScoreResult): ReasonLine[] {
  const lines: ReasonLine[] = [];
  if (result.caps.includes("gusts")) lines.push({ icon: "wind", text: t("cap.gusts") });
  for (const r of result.reasons) {
    if (lines.length >= 3) break;
    lines.push({ icon: REASON_ICON[r.factor], text: reasonText(r) });
  }
  return lines;
}

export type AdvisoryVariant = "danger" | "warn" | "info";
export interface AdvisoryView {
  readonly kind: Advisory["kind"];
  readonly variant: AdvisoryVariant;
  readonly icon: string;
  readonly title: string;
  readonly body: string;
}

const ORDER: readonly Advisory["kind"][] = ["thunder", "surf", "heat", "uv", "fog", "marine_far", "marine_missing"];

function view(a: Advisory): AdvisoryView {
  const value = a.value ?? 0;
  switch (a.kind) {
    case "thunder":
      return {
        kind: a.kind, variant: "danger", icon: "bolt", title: t("advisory.thunder.title"),
        body: a.from === null ? t("advisory.thunder.body.allDay") : t("advisory.thunder.body", { time: hourLabel(a.from) }),
      };
    case "surf":
      return { kind: a.kind, variant: "danger", icon: "wave", title: t("advisory.surf.title"), body: t("advisory.surf.body", { ft: feet(value) }) };
    case "heat":
      return { kind: a.kind, variant: "danger", icon: "thermometer", title: t("advisory.heat.title"), body: t("advisory.heat.body", { f: whole(value) }) };
    case "uv": {
      const extreme = value >= 11;
      return {
        kind: a.kind, variant: "warn", icon: "sun",
        title: t(extreme ? "advisory.uv.extreme.title" : "advisory.uv.title"),
        body: t(extreme ? "advisory.uv.extreme.body" : "advisory.uv.body", { uv: whole(value) }),
      };
    }
    case "fog":
      return { kind: a.kind, variant: "warn", icon: "cloud", title: t("advisory.fog.title"), body: t("advisory.fog.body") };
    case "marine_far":
      return { kind: a.kind, variant: "info", icon: "info", title: t("advisory.marine_far.title"), body: t("advisory.marine_far.body", { mi: whole(value * 0.621) }) };
    case "marine_missing":
      return { kind: a.kind, variant: "info", icon: "info", title: t("advisory.marine_missing.title"), body: t("advisory.marine_missing.body") };
  }
}

export function advisoryViews(advisories: readonly Advisory[]): AdvisoryView[] {
  return [...advisories].sort((x, y) => ORDER.indexOf(x.kind) - ORDER.indexOf(y.kind)).map(view);
}

/** WMO weather code to a day-chip icon (icons.svg names). */
export function weatherIcon(code: number | null): string {
  if (code === null) return "cloud";
  if (code <= 1) return "sun";
  if (code === 2) return "cloud-sun";
  if (code === 3 || code === 45 || code === 48) return "cloud";
  if (code >= 95) return "storm";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  return "cloud";
}
