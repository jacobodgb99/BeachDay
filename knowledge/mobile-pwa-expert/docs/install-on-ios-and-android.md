# Install prompts on iPhone and Android

Sources:
- MDN, Making PWAs installable: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable>
- MDN, Trigger installation from your PWA: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Trigger_install_prompt>
- MDN, `beforeinstallprompt`: <https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeinstallprompt_event>
- MDN, `display-mode` media feature: <https://developer.mozilla.org/en-US/docs/Web/CSS/@media/display-mode>
- web.dev, install criteria: <https://web.dev/articles/install-criteria> · Learn PWA installation: <https://web.dev/learn/pwa/installation>

## Android / Chromium
Chrome fires `beforeinstallprompt` and shows its install promotion only when (web.dev):
- the app isn't already installed;
- the user has "clicked or tapped on the page at least once" **and** "spent at least 30 seconds viewing the page";
- the page is served over HTTPS, and the manifest meets the requirements (`manifest-and-icons.md`).

Custom Install button (MDN):
1. `addEventListener("beforeinstallprompt", e => { e.preventDefault(); installPrompt = e; showButton(); })`
2. On click: `const { outcome } = await installPrompt.prompt();`. `outcome` is `"accepted"` or `"dismissed"`. "We can only call it once for each BeforeInstallPromptEvent instance", so clear it afterwards and hide the button.
3. `addEventListener("appinstalled", hideButton)`.
MDN: `beforeinstallprompt` "is non-standard and currently only implemented in Chromium-based browsers". Always keep the browser menu install path working.

## iPhone / iPad
- "A browser prompt to install your PWA doesn't exist on iOS and iPadOS… These apps have to be added manually to the home screen using a browser share menu" (web.dev).
- "On iOS 16.4 and later, PWAs can be installed from the Share menu in Safari, Chrome, Edge, Firefox, and Orion"; on 16.3 and earlier only Safari (MDN).
- Steps: Share → Add to Home Screen → confirm the (editable) name → Add.
- Each install gets its own isolated storage ("you can install the same PWA multiple times").
- No badging or app shortcuts on iOS.

## Detecting installed mode
`matchMedia("(display-mode: standalone)").matches`, plus `navigator.standalone === true` on iOS Safari. Use it to hide install hints and show in-app Back buttons (no browser chrome in standalone).

## Beach Day rules
- Android: our Install button only after `beforeinstallprompt`. Never nag; once dismissed, hide for 30 days.
- iOS: a one-time, dismissible hint ("Tap Share, then Add to Home Screen") only in a browser tab, never in standalone.
- See `examples/02-offline-and-update-flow`.
