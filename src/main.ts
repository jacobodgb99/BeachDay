// Forecast page entry (index.html): shell, then the beach picker and today's card. Open-Meteo is called from here, in the browser (D-001).
import { t } from "./ui/copy.ts";
import { mountForecast } from "./ui/forecast/view.ts";
import { loadBeachList, startListening } from "./ui/forecast/store.ts";
import { openAccount } from "./ui/open-account.ts";
import { mountShell } from "./ui/shell.ts";

const shell = mountShell({ title: t("app.tagline"), onAccount: openAccount });
shell.main.classList.add("stack");
mountForecast(shell.main);
startListening();
void loadBeachList();
