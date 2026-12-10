---
name: technical-decision-records
description: "Write and maintain architecture decision records (ADRs) and keep docs/ current, cited and consistent with docs/decisions.md. Use when a design choice is made or reversed, or when docs disagree with each other or with the code."
---

# Technical decision records (K5)

Owner: software-architect. Shared by: orchestrator, security-expert, netlify-engineer.

- The decision log is `docs/decisions.md` (D-001 …). **A decision there overrides docs 01–05.** Newest last; never delete, mark as "Superseded by D-0xx".
- Format per decision: ID, date, one-line decision, status (Proposed/Accepted/Superseded), then context, the consequence for Beach Day, and sources.
- Only the human project lead accepts a decision. Agents may draft a "Proposed" entry and must say what it changes.
- After a decision, update every doc that disagrees with it in the same change and link back (`[D-00x](decisions.md)`).
- Cite official docs with full URLs for every factual claim (limits, prices, API fields). Mark anything unverified as "to verify".
- Current decisions: D-001 PWA + static + Functions, no other servers · D-002 no rip-current proxy, link to NWS · D-003 Approve commits straight to `main` · D-004 Netlify Free plan · D-005 fine-grained PAT.
