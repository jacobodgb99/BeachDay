# 02 · Copy decks with a runnable lint

**What good looks like:** every user-facing string lives in a deck (`copy.en.json`, and `copy.auth.en.json` for sign-in) with a character budget, and a translated deck (`copy.es.json`, `copy.auth.es.json`: drafts that need native review) uses the same keys and placeholders. A lint script enforces the rules nobody should have to remember:
- **D-002 safety wording:** never "safe" or "seguro", never "no rip currents", no guarantees.
- The NWS rip-current link and the Open-Meteo attribution must match their **exact** text (forecast deck). In the auth deck, `auth.google.button` must be exactly "Continue with Google", one of the three call-to-action texts in Google's branding guidelines.
- **Auth wording:** never reveal whether an account exists ("No account found", "already registered", "wrong password", "email not found"), and one vocabulary: "sign in" and "sign out", never "log in".
- **Length budgets** per string. HIG Writing: "If you can use fewer words, do so."
- **Sentence case.** HIG Writing: "Choose a style for each UI element type and use it consistently". This check is a heuristic, with an allow-list for proper nouns and units (Google, Agents, Supabase, Day). A capital is fine after `.`, `?`, `:`, `·` or `(`.
- A calm tone: no exclamation marks and no filler ("please", "oops").
- **i18n:** every English key exists in each translation with the same `{placeholders}`, and translations more than 60 % over the English budget get a layout warning.

Sources: HIG Writing <https://developer.apple.com/design/human-interface-guidelines/writing>, `docs/decisions.md` D-002, Google <https://developers.google.com/identity/branding-guidelines>, OWASP <https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html>, and `../../docs/hig-writing-onboarding-help-inclusion.md`. The auth flows these strings belong to: `docs/design/ux/auth-flows.md`.

## Run
```bash
node lint-copy.mjs                  # forecast deck, then auth deck (both with their Spanish drafts)
node lint-copy.mjs bad.en.json      # must exit 1
node lint-copy.mjs bad.auth.en.json # must exit 1
```
With arguments the script lints `<english-deck> [translation ...]` only.

## Results
- 2026-12-11, forecast deck before the auth work: `24 keys, 0 errors, 0 warnings`, exit 0. `bad.en.json`: 9 errors, exit 1. A Spanish deck with `{mph}` renamed to `{millas}`: the placeholder-mismatch error, exit 1.
- **Auth deck (82 keys) and the rewritten script: not run when written.** The author (Wren) had no shell in that session, so the strings and the new rules were checked by hand against the script's regexes. Run the three commands above and record the output here. Expected: the first command exits 0 with `copy.en.json: 24 keys` and `copy.auth.en.json: 82 keys`; the two bad decks exit 1 (every entry in `bad.auth.en.json` should produce at least one error).

## How the team uses it
QA runs it in CI on every copy change. Wren owns the decks; engineers never hard-code strings. The Spanish decks stay marked as drafts until a native speaker reviews them.
