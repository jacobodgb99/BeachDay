---
name: data-visualization
description: "Draw Beach Day's hourly score, wind and wave charts as accessible SVG with text and table alternatives and colour-blind-safe encodings. Use when building or reviewing any chart or graphic that shows forecast data."
---

# Data visualisation (E6)

Owner: frontend-engineer. Shared by: ui-designer-apple-liquid-glass, ux-designer-apple-hig.

- **SVG**, not canvas: crisp, stylable with tokens, accessible. Small hand-written components; no chart library unless needed.
- Every chart has a **text summary** ("Best 9 am–1 pm; rain 60 % after 3 pm") and a visually hidden **data table**. SVG gets `role="img"` and an `aria-label` or `aria-labelledby`.
- **Colour is never the only signal:** label bars with values or text, use patterns or icons for advisories, keep line/bar contrast ≥ 3:1 against neighbours (WCAG 1.4.11).
- Score colours map to labels (Great/Good/Fair/Poor) and come from tokens; check them for common colour-vision deficiencies.
- Show the **best window** as a highlighted band with a text label.
- Time axis in `America/New_York`, hour labels like "9 am"; units spelled out for screen readers ("miles per hour").
- Horizontal scrolling or swiping needs **buttons** as an alternative (WCAG 2.5.7).
- Keep charts legible in sunlight: thick strokes, large labels, high contrast.
