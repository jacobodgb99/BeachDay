# Web app manifest and icons

Sources:
- MDN, Making PWAs installable: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable>
- MDN, Web app manifests: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest>
- web.dev, What does it take to be installable? <https://web.dev/articles/install-criteria>
- web.dev, Adaptive icon support with maskable icons: <https://web.dev/articles/maskable-icon>
- web.dev, Learn PWA: Installation: <https://web.dev/learn/pwa/installation>

## Linking
Every page references the manifest: `<link rel="manifest" href="/manifest.webmanifest">`. MDN: "If the PWA has more than one page, every page must reference the manifest in this way."

## Members Chromium requires (MDN, quote)
"Chromium-based browsers, including Google Chrome, Samsung Internet, and Microsoft Edge, require that the manifest includes the following members:
- `name` or `short_name`
- `icons` must contain a 192px and a 512px icon
- `start_url`
- `display` and/or `display_override`
- `prefer_related_applications` must be false or not present"

web.dev adds that `display` "must be one of `fullscreen`, `standalone`, `minimal-ui`, or `window-controls-overlay`". It also "highly recommend[s]" `screenshots` and `description` for the richer install UI.

## iOS specifics (web.dev Learn PWA)
- Add `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">`. Without it, "the icon on the home screen will be a screenshot of your PWA when the user installed it."
- "On iOS and iPadOS, only the standalone display mode is supported." `minimal-ui` falls back to a browser shortcut and `fullscreen` to `standalone`.

## Maskable icons (web.dev)
- Android crops icons to a shape. Declare a separate icon with `"purpose": "maskable"`.
- "minimum safe zone… a circle at the center of the icon with a radius equal to 40% of the icon width". Keep the logo inside it, with full-bleed background colour.
- Default `purpose` is `"any"`. web.dev: "We don't recommend using multiple purposes for maskable icons. Using maskable icons as any icons adds unnecessary padding." Ship separate `any` and `maskable` files.

## Beach Day manifest checklist
`name`, `short_name` ≤ 12 chars, `start_url: "/"`, `scope: "/"`, `display: "standalone"`, `background_color` = splash, `theme_color` = toolbar, icons 192 + 512 (`any`) and 512 (`maskable`), apple-touch-icon 180 × 180, `description`, optional `screenshots`. Validated by `examples/01-manifest-check`.
