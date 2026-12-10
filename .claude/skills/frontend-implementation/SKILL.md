---
name: frontend-implementation
description: "Build Beach Day's UI with semantic HTML, modern CSS (custom properties, container queries, backdrop-filter with fallbacks), mobile-first layout and small, framework-free state handling. Use when building or changing screens and components in index.html, src/ui or the console front end."
---

# Front-end implementation (E5)

Owner: frontend-engineer. Shared by: mobile-pwa-expert, agent-console-engineer, ui-designer-apple-liquid-glass.

- **Semantic HTML first:** `header`, `main`, `nav`, `section` with headings, `button` for actions, `a` for navigation, `dialog` for sheets. No clickable `div`s.
- **Mobile-first CSS:** design for 360–430 px wide, then enhance. Use container queries for cards, `clamp()` for type, logical properties, `env(safe-area-inset-*)` for notches.
- **Tokens only:** colours, spacing, radii, materials come from `src/ui/tokens.css` (`design-system-tokens`). No raw hex in components.
- **Glass with fallbacks:** `backdrop-filter` behind `@supports`; solid surfaces under `prefers-reduced-transparency: reduce` and `prefers-contrast: more`.
- **Motion:** honour `prefers-reduced-motion`.
- **State:** one small store (plain module with subscribe) holding selected beach (persisted in `localStorage`), forecast, loading/error/offline flags. Render from state; no hidden DOM state.
- **Every view has loading, empty, error and offline states** (`apple-hig-interaction-design`).
- **Safe rendering:** set text with `textContent`; never `innerHTML` with API, user or model text (`web-app-security`).
- Screens: beach picker, today card (score, label, best window, reasons, advisories), multi-day strip (with prev/next buttons), hourly chart, details (sources, NWS link, attribution).
