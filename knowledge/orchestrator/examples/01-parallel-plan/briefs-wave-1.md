# Wave 1 briefs: sent as three Agent calls in ONE message, so they run concurrently

---
**To: open-meteo-integration-expert (T1)**
Objective: add Hollywood Beach (26.0112, -80.1184) to `public/data/beaches.json` and record its forecast and marine fixtures.
Context: D-001 (the browser calls Open-Meteo; never from CI), D-002 (each beach has the NWS rip-current URL). Fort Lauderdale's marine cell snapped 18.9 km away. Check Hollywood's snap distance, and if it's over 10 km, make sure `marineMissing` handling covers it.
Boundaries: you own `public/data/beaches.json` and `tests/fixtures/**`. Don't edit `src/ui/**`.
Sources: your skill `open-meteo-apis`; `knowledge/open-meteo-integration-expert/`.
Output: at most 200 words: files changed, snap distance in km, test results. End with `Needs: …` or `Needs: none`.
Stop when: unit tests pass with the new fixtures.

---
**To: ux-designer-apple-hig, Wren (T2)**
Objective: spec the hourly wave chart on Today: states (loaded, marine missing, stale), the one-sentence summary that becomes the chart's accessible name, the table columns, and the copy keys.
Context: today-screen spec S7 "Wave data unavailable for this beach today". HIG Charts: summarize rather than label every point.
Boundaries: write `docs/design/ux/wave-chart.md` and the copy keys only.
Output: at most 200 words plus the doc path. Copy lint result. `Needs:` line.

---
**To: ui-designer-apple-liquid-glass, Sable (T3)**
Objective: chart colors and stroke tokens for waves (light, dark, increased contrast) and a visual spec.
Context: chart marks need 3:1 non-text contrast (WCAG 1.4.11). The chart sits in the content layer, so no glass.
Boundaries: `src/ui/tokens.css`, `docs/design/visual/**`.
Output: at most 200 words, the contrast check output (`N checks, 0 failures`), and a `Needs:` line.
