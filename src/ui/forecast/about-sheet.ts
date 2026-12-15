// "About the score" sheet (forecast-flows.md section 2): the score in five short lines, the flag colours, and a link to /how-it-works/.
// The flag lines never say the water is safe, and a beach with no flags can still have hazards.
import { t } from "../copy.ts";
import { h } from "../dom.ts";
import { createSheet } from "../sheet.ts";

export function openAboutSheet(opener: HTMLElement): void {
  const sheet = createSheet(t("about.title"));
  sheet.body.append(
    h("p", {}, t("about.p1")),
    h("p", {}, t("about.p2")),
    h("p", {}, t("about.p3")),
    h("p", {}, t("about.p4")),
    h("h3", { class: "text-headline" }, t("about.flags.title")),
    h("ul", {}, ...["green", "yellow", "red", "doubleRed", "purple"].map((k) => h("li", {}, t(`about.flags.${k}`)))),
    h("p", {}, t("about.flags.note")),
    h("p", {}, h("a", { href: "/how-it-works/" }, t("about.more"))),
  );
  sheet.open(opener);
}
