---
name: design-system-tokens
description: "Define Beach Day's design tokens and component specs: colour, type, spacing, radius, elevation and glass-material tokens as CSS custom properties, plus specs for the score card, chips, sheets and charts, and the handoff to engineering. Use when adding or changing tokens or specifying a component."
---

# Design system and tokens (D3)

Owner: ui-designer-apple-liquid-glass (Sable). Shared by: ux-designer-apple-hig, frontend-engineer.

## Tokens live in `src/ui/tokens.css`
```css
:root {
  --color-bg: …; --color-text: …; --color-text-secondary: …; --color-accent: …;
  --score-great: …; --score-good: …; --score-fair: …; --score-poor: …;
  --advisory-warn: …; --advisory-danger: …;
  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px; --space-6: 24px; --space-8: 32px;
  --radius-sm: 10px; --radius-md: 16px; --radius-lg: 24px; --radius-pill: 999px;
  --glass-bg: rgb(255 255 255 / .55); --glass-blur: 20px; --glass-border: rgb(255 255 255 / .5);
  --elev-1: …; --elev-2: …;
  --font-body: -apple-system, system-ui, "Segoe UI", Roboto, sans-serif;
  --text-body: 1.0625rem; --text-title: 1.75rem; --text-footnote: .8125rem;
  --target-min: 44px;
}
@media (prefers-color-scheme: dark) { :root { … } }
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) { :root { --glass-bg: var(--color-surface-solid); --glass-blur: 0; } }
```
Names describe purpose, not value. Every colour pair used for text is checked for contrast (≥ 4.5:1 text, ≥ 3:1 UI) in light, dark and high-contrast.

## Component specs
For each component (score card, day chip, advisory banner, beach picker, sheet, hourly chart, install hint, console diff view): anatomy, tokens used, sizes, all states (default, pressed, focused, disabled, loading, error), accessibility notes (role, name, focus order). Store in `docs/design/visual/`.

## Handoff
Engineers use tokens only; a missing token is a design request, not a hard-coded value.
