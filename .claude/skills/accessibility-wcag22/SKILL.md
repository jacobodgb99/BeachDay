---
name: accessibility-wcag22
description: "Make Beach Day meet WCAG 2.2 AA: contrast and colour-independent meaning, target sizes, focus not obscured, no drag-only controls, live regions for updates and chat, screen readers (VoiceOver, TalkBack), and accessible sign-in (Supabase Auth, proposed in D-007). Use when designing, building or reviewing any screen, component or interaction."
---

# Accessibility, WCAG 2.2 AA (D5)

Owner: ux-designer-apple-hig (Wren). Shared by: ui-designer-apple-liquid-glass, frontend-engineer, mobile-pwa-expert, qa-engineer, agent-console-engineer. Full detail: `docs/05-testing-and-accessibility.md` §2.

## Must-haves
- **1.4.1 Colour alone:** score = colour + label + number; advisories = icon + text.
- **1.4.3 / 1.4.11 Contrast:** text ≥ 4.5:1 (large ≥ 3:1); UI parts, chart lines, focus rings ≥ 3:1. Check over glass, in dark mode and high contrast.
- **1.1.1 Text alternatives:** charts have a summary and data table; icons have names.
- **2.4.7 / 2.4.11 Focus visible and not obscured:** sticky bars and the install hint never cover the focused element.
- **2.5.7 Dragging:** swipe/drag has buttons.
- **2.5.8 Target size:** ≥ 24 × 24 px (we use ≥ 44 for main controls).
- **3.2.6 Consistent help:** "About the score" in the same place everywhere.
- **3.3.7 Redundant entry:** remember the chosen beach.
- **3.3.8 Accessible authentication:** every sign-in, sign-up and set-new-password form allows paste and password managers (`autocomplete` `email`, `current-password`, `new-password`; no blocked paste, no cognitive test). Continue with Google follows Google's button rules. Flows and copy: `docs/design/ux/auth-flows.md`.
- **3.3.1 / 3.3.3 Errors:** visible labels, errors tied to fields with `aria-describedby`, a polite live region for "Signing in…"; wording never reveals whether an account exists.
- **4.1.3 Status messages:** forecast refresh, offline state and streaming chat announced via `aria-live="polite"` (not every token: announce completed messages).

## Screen readers
Logical heading order, landmarks, `lang="en"`, units read well (`°F` → "degrees Fahrenheit"), dialogs/sheets trap and return focus. Test with VoiceOver (iOS Safari) and TalkBack (Android Chrome).

## Also
Respect `prefers-reduced-motion`, `prefers-reduced-transparency`, `prefers-contrast`; text zoom to 200 % without loss; works in portrait and landscape.
