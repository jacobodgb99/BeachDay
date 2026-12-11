# Example 1: a manifest and icon set that pass the install requirements

What good looks like:
- `site/manifest.webmanifest` has every member Chromium requires (MDN): `name`/`short_name`, `start_url`, `display: standalone`, and 192 + 512 px icons. It also has `scope`, `description`, theme colours and a **separate** maskable icon, as web.dev recommends.
- `apple-touch-icon` (180 px) is linked in `index.html` for iOS.
- Icons are rendered from one SVG. The maskable art is scaled to 0.8 so it stays inside the 40 %-radius safe zone.

Run (needs `playwright`; the pre-installed Chromium works):
```bash
node make-icons.mjs      # writes site/icons/*.png
node check-manifest.mjs  # static check + Chromium's manifest parser
```
Output (2026-12-11):
```
static manifest check: OK
Chromium parsed http://localhost:36975/manifest.webmanifest → display: kStandalone icons: 3 errors: []
OK
```

What we learned while testing:
- Chromium's manifest parser **does** catch real mistakes. Broken JSON gave `Line: 1, column: 50, Syntax error.`; `"start_url": 5` gave `property 'start_url' ignored, type string expected.`; `"display": "bogus"` gave `unknown 'display' value ignored.`
- `Page.getInstallabilityErrors` returned `[]` in headless Chromium even with no icons or `display: "browser"`. Don't use it as proof. Check installability in Chrome DevTools → Application → Manifest, and on real devices (`qa-engineer`).
