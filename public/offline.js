// Offline fallback page behaviour (Pip). External file because the CSP is script-src 'self' (no inline script).
// "Try again" is a plain link to the same URL (href=""), so it works even with scripts off; the service worker serves this page
// at the URL the person asked for, so following it retries that URL. This script only reloads by itself when the connection returns.
window.addEventListener("online", () => location.reload());
