---
name: device-release-testing
description: "Run Beach Day's device and release checks: real iPhone (Safari and Home Screen app) and Android (Chrome WebAPK) passes, deploy-preview checks, post-deploy smoke tests and release sign-off. Use before a production release and after any change to the PWA, service worker or install flow."
---

# Device and release testing (Q4)

Owner: qa-engineer. Shared by: mobile-pwa-expert, netlify-engineer.

## Devices (per release)
| Device | Checks |
|---|---|
| iPhone, current iOS, Safari | page works; Add to Home Screen hint once; install via Share; standalone launch with icon and splash; offline reload shows last forecast; update prompt after a new deploy; safe areas OK |
| Android, Chrome | Install button (from `beforeinstallprompt`) and menu install → WebAPK; standalone; offline; update prompt |
| Desktop Chrome + Safari | layout scales, keyboard use |

## Release checklist
1. All automated suites green on the Deploy Preview (Deploy Previews cost no credits).
2. axe clean; manual a11y pass done (`accessibility-testing`).
3. `security-expert` sign-off (release veto).
4. Lighthouse performance and best practices on mobile; installability checked by hand (Lighthouse 12 has no PWA category).
5. Batch the release into **one** production deploy (15 credits, D-004).
6. After deploy: smoke test (`observability-incident-response`), `/version.json` matches.
7. Sign-off note in `tests/reports/release-<date>.md`: version, devices, results, known issues.
