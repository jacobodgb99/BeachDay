---
name: apple-hig-interaction-design
description: "Design how Beach Day works following Apple's Human Interface Guidelines: hierarchy, tab and navigation patterns, sheets, gestures with button alternatives, 44 pt touch targets, safe areas, feedback and loading/empty/error/offline states, and standalone-mode navigation. Use when designing flows, screens, navigation or interaction details."
---

# Apple HIG interaction design (D2)

Owner: ux-designer-apple-hig (Wren). Shared by: ui-designer-apple-liquid-glass, frontend-engineer, mobile-pwa-expert.

## Structure
- **Clear hierarchy:** the answer first ("Saturday: Great beach day, best 9 am–1 pm"), then reasons, then details.
- Navigation: a small tab bar (Today · Week · Beaches) or a single scrolling screen with a beach switcher; details in a **sheet**. Keep depth shallow.
- In standalone (installed) mode there's no browser Back button: every pushed view or sheet has a visible Back/Close.

## Touch
- Targets ≥ **44 × 44 pt** (CSS px) for main controls; never below 24 × 24 (WCAG 2.5.8).
- Respect safe areas (`env(safe-area-inset-*)`), keep primary actions in the thumb zone.
- Every gesture (swipe days, drag chart) has a button alternative.

## Feedback and states
Every view designs **loading** (skeleton, no spinner wall), **empty** (no beach picked yet → helpful prompt), **error** (plain words + Retry), **offline** ("Showing forecast from 7:42 am") and **stale marine data** states. Pull-to-refresh optional; a Refresh button always.

## Platform fit
iPhone: Share → Add to Home Screen hint only in Safari, once, dismissible. Android: our Install button from `beforeinstallprompt`. Use native controls (`select`, `button`, `dialog`) so the platform behaviour comes for free.
