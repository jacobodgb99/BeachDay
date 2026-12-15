// Sunlight mode (shell.md section 6): html[data-appearance="sun"] plus white theme-color metas. Stored as one boolean in localStorage
// on the forecast and info pages only; the console and sign-in pages follow the system (they never call initAppearance).
const KEY = "beachday.appearance";
const SUN_THEME = "#ffffff";

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "sun";
  } catch {
    return false;
  }
}

export function isSunlight(): boolean {
  return document.documentElement.dataset["appearance"] === "sun";
}

function metas(): HTMLMetaElement[] {
  return [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
}

export function setSunlight(on: boolean, persist = true): void {
  const root = document.documentElement;
  if (on) root.dataset["appearance"] = "sun";
  else delete root.dataset["appearance"];
  for (const m of metas()) {
    if (m.dataset["original"] === undefined) m.dataset["original"] = m.content;
    m.content = on ? SUN_THEME : (m.dataset["original"] ?? m.content);
  }
  if (!persist) return;
  try {
    if (on) localStorage.setItem(KEY, "sun");
    else localStorage.removeItem(KEY);
  } catch {
    // private mode: the choice lasts for this page only
  }
}

/** Apply the stored choice before the first paint of the rendered page. */
export function initAppearance(): void {
  if (read()) setSunlight(true, false);
}
