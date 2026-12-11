# 01 · Flow and state spec for one screen

**What good looks like:** a spec that engineering, design and QA can each act on without a meeting. It covers the job to be done, the content order, a state table with *every* state (trigger, display, announcement and action), interaction rules with their HIG/WCAG reasons, and Given/When/Then acceptance criteria that QA turns straight into tests.

Sources: HIG Layout, Loading, Feedback, Alerts, Tab bars, Sheets and Writing, and WCAG 2.2 (2.4.11, 2.5.7, 2.5.8, 4.1.3), all cited in `../../docs/`.

Not runnable on its own. AC3 is enforced by `../02-copy-deck-lint`, and the 44 px and focus rules by `../03-targets-focus-and-sheet`. The S4/S5 offline states match `qa-engineer/examples/01-e2e-mocked-forecast`.
