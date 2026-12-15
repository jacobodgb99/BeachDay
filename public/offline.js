// Offline fallback page behaviour (Pip). External file because the CSP is script-src 'self' (no inline script).
// The "Try again" button needs script, so it starts hidden and is shown here. The page reloads by itself when the
// connection comes back. The service worker serves this page at the URL the person asked for, so reload() retries that URL.
(() => {
  const retry = document.getElementById("retry");
  const status = document.getElementById("status");
  if (!retry || !status) return;
  retry.hidden = false;
  retry.addEventListener("click", () => {
    if (navigator.onLine) {
      status.textContent = "Trying again…";
      location.reload();
    } else {
      status.textContent = "Still offline. Check your connection and try again.";
    }
  });
  window.addEventListener("online", () => location.reload());
})();
