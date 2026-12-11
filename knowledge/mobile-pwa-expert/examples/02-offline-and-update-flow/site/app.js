// Page side: register the worker, offer an update prompt, and handle install UI on Android and iOS.
// Sources: MDN Using Service Workers; web.dev service-worker-lifecycle; MDN Trigger install prompt.
const $ = (id) => document.getElementById(id);
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

// --- Install (Android/Chromium): only after beforeinstallprompt, and the prompt can be used once.
let installPrompt = null;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; $("install").hidden = false; });
$("install").addEventListener("click", async () => {
  if (!installPrompt) return;
  const { outcome } = await installPrompt.prompt();      // "accepted" | "dismissed"
  installPrompt = null; $("install").hidden = true;
  if (outcome === "dismissed") localStorage.setItem("installDismissedAt", String(Date.now()));
});
addEventListener("appinstalled", () => { $("install").hidden = true; });

// --- Install (iOS): no prompt API; show a one-time hint in the browser, never in standalone mode.
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
if (isIOS && !standalone && !localStorage.getItem("iosHintSeen")) { $("ios-hint").hidden = false; localStorage.setItem("iosHintSeen", "1"); }

// --- Updates: wait for the new worker, let the person choose when to reload.
function offerUpdate(worker) {
  $("update").hidden = false;
  $("reload").onclick = () => worker.postMessage({ type: "SKIP_WAITING" });
}
if ("serviceWorker" in navigator) {
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
  reg.addEventListener("updatefound", () => {
    const w = reg.installing;
    w.addEventListener("statechange", () => {
      if (w.state === "installed" && navigator.serviceWorker.controller) offerUpdate(w);  // an update, not the first install
    });
  });
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloading) { reloading = true; location.reload(); } });
  window.__reg = reg; // for the test
}

// --- Forecast: the worker decides network vs cache; the page shows the age.
try {
  const res = await fetch("/forecast.json");
  const data = await res.json();
  const when = res.headers.get("x-fetched-at");
  $("status").textContent = `${data.beach}: ${data.label}${when ? ` (last updated ${new Date(when).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })})` : ""}`;
} catch {
  $("status").textContent = "You're offline and no forecast is saved yet.";
}
