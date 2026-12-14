---
name: accessibility-testing
description: "Test Beach Day's accessibility: axe-core in Playwright runs, plus manual keyboard, VoiceOver, TalkBack, 200 % zoom, reduced motion/transparency and contrast passes. Use when a screen or component changes, before a release, or when reviewing an accessibility claim."
---

# Accessibility testing (Q2)

Owner: qa-engineer. Shared by: ux-designer-apple-hig, frontend-engineer.

## Automated (every PR)
`@axe-core/playwright` on every page **and state** (loading, error, offline, sheet open, every sign-in state (sign in, sign up, check your email, forgot password, set new password, session expired, not authorised, sign-in unavailable), chat, diff view). Gate: **zero serious or critical** violations. Tag rules `wcag2a, wcag2aa, wcag21aa, wcag22aa`.

## Manual (per release)
1. **Keyboard only:** every control reachable, visible focus, logical order, focus never hidden under sticky bars, sheets trap and return focus, Escape closes.
2. **VoiceOver (iPhone Safari and Home Screen app):** score read as "Great, 86 out of 100", advisories read, charts have summaries, units read correctly.
3. **TalkBack (Android Chrome / installed app):** same checks.
4. **Zoom 200 % / large text:** no lost content or overlapping.
5. **Preferences:** reduced motion, reduced transparency, increased contrast, dark mode.
6. **Contrast spot checks** over glass surfaces and in sunlight mode.
7. **Targets:** main controls ≥ 44 px, nothing below 24 px.
8. **Sign-in screens (SC 3.3.8):** password managers fill and save, paste works, focus order matches `auth-flows.md`, errors are read on the field, the Google button reads "Continue with Google" (`docs/05-testing-and-accessibility.md` §2.2).

Write results in `tests/reports/a11y-<date>.md` with WCAG criterion, severity and owner. axe passing is necessary, not sufficient.
