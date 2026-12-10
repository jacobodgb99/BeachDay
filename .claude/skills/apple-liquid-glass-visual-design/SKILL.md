---
name: apple-liquid-glass-visual-design
description: "Design Beach Day's look in Apple's Liquid Glass style: translucent layered materials over content, vibrancy, depth, restrained colour, SF-style type scale, icons, dark mode, legibility in bright sunlight, and fallbacks for reduced transparency and increased contrast. Use when designing or reviewing visuals, colours, materials, icons or motion."
---

# Apple Liquid Glass visual design (D1)

Owner: ui-designer-apple-liquid-glass (Sable). Shared by: ux-designer-apple-hig, frontend-engineer.

## The material
- **Glass sits on top of content, not inside it.** Use it for the navigation layer: tab bar, toolbars, sheets, the floating score card header. Content (forecast, charts) stays on solid, legible surfaces.
- Translucent blur (`backdrop-filter: blur() saturate()`), a subtle light edge (inner highlight), soft shadow for depth. Two or three elevation levels, no more.
- Vibrancy: text and icons on glass use high-contrast foregrounds, never mid-grey on blur.
- Restrained colour: neutral glass plus one accent (sea/teal) and the four score colours. Let the beach imagery or the sky gradient carry the mood.

## Type and icons
System font stack (SF Pro on Apple devices). Scale: large title 34, title 28/22, headline 17 semibold, body 17, footnote 13 (px at 1×). Support Dynamic Type via `rem`. Icons: simple, consistent stroke, filled for selected state; every icon has a text label or accessible name.

## Light, dark and sun
- Light and dark themes from tokens. **Sunlight mode:** text contrast well above 4.5:1, thicker strokes, less transparency.
- `@media (prefers-reduced-transparency: reduce)` → opaque surfaces. `@media (prefers-contrast: more)` → solid surfaces, stronger borders. `@supports not (backdrop-filter: blur(1px))` → solid fallback.

## Motion
Short, purposeful (150–300 ms), springy but calm. Everything has a `prefers-reduced-motion` version (fade or none).

## Deliverables
Tokens (`design-system-tokens`), component specs with states, icon and splash art. Never imitate Apple's own app screens or trademarks; follow the style, not the assets.
