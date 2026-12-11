# 02 · Copy deck with a runnable lint

**What good looks like:** every user-facing string lives in one deck (`copy.en.json`) with a character budget, and a translated deck (`copy.es.json`, a draft that needs native review) uses the same keys and placeholders. A lint script enforces the rules nobody should have to remember:
- **D-002 safety wording:** never "safe" or "seguro", never "no rip currents", no guarantees.
- The NWS rip-current link and the Open-Meteo attribution must match their **exact** text.
- **Length budgets** per string. HIG Writing: "If you can use fewer words, do so."
- **Sentence case.** HIG Writing: "Choose a style for each UI element type and use it consistently". This check is a heuristic, with an allow-list for proper nouns and units.
- A calm tone: no exclamation marks and no filler ("please", "oops").
- **i18n:** every English key exists in each translation with the same `{placeholders}`, and translations more than 60 % over the English budget get a layout warning.

Sources: HIG Writing <https://developer.apple.com/design/human-interface-guidelines/writing>, `docs/decisions.md` D-002, and `../../docs/hig-writing-onboarding-help-inclusion.md`.

## Run
```bash
node lint-copy.mjs
```
```bash
node lint-copy.mjs bad.en.json
```
Results when written (2026-12-11):
- The real decks: `24 keys, 0 errors, 0 warnings`, exit 0.
- `bad.en.json`: 9 errors, exit 1 ("Safe To Swim!", the wrong NWS link text, "no rip currents… guaranteed", over-budget strings and Title Case).
- A Spanish deck with `{mph}` renamed to `{millas}`: the placeholder-mismatch error, exit 1.

## How the team uses it
QA runs it in CI on every copy change. Wren owns the deck; engineers never hard-code strings. The Spanish deck stays marked as a draft until a native speaker reviews it.
