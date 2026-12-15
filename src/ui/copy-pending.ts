// Strings the screens need that are not in Wren's decks yet. They are listed in the frontend report so Wren can add them
// to src/copy/en.json; when a key appears there, `t()` uses the deck and this entry can be deleted.
export const PENDING: Readonly<Record<string, { readonly text: string }>> = {
  "nav.agents": { text: "Agents" },
  "nav.site.a11y": { text: "Site" },
  "sunlight.label": { text: "Sunlight mode" },
  "days.earlier": { text: "Earlier days" },
  "days.later": { text: "Later days" },
  "days.chip.today": { text: "Today" },
  "brand.home.a11y": { text: "Beach Day, home" },
  "status.marineStale": { text: "Wave data may be older than the forecast." },
  "about.close": { text: "Close" },
  "install.ios.share": { text: "Share" },
  "page.guide.last.links": { text: "Next" },
};
