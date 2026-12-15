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
- **Auth deck and the rewritten script (2026-12-11).** Wren had no shell, so the orchestrator ran the first version. It found one bug: a proper noun at the end of a sentence ("Google.", "Supabase.") was flagged as Title Case, because the allow-list was matched against the word with its full stop. Fixed by matching the word without trailing full stops (`core`), and by adding Beach to the proper-noun list. Results of the first run, before the fix: `bad.en.json` 4 keys, 9 errors, exit 1; `bad.auth.en.json` 8 keys, 12 errors, exit 1 (account enumeration x2, "log in", "safe", over budget, exact "Continue with Google"); `copy.auth.en.json` then had 82 keys, with only the 2 false positives. On 2026-12-14 the deck was changed for code-first email (Ellis's routes, 89 keys) and then for sign-up closed and the two-step check (97 keys), so the counts below changed from that first run. Expected after the fix, to be confirmed by a re-run: the first command prints `copy.en.json: 24 keys, 0 errors, 0 warnings` and `copy.auth.en.json: 97 keys, 0 errors` and exits 0 (warnings, if any, are layout hints for Spanish and do not fail); `bad.en.json` still 9 errors and `bad.auth.en.json` still 12 errors, both exit 1, because the fix only loosens the Title Case check for proper nouns.

## Build decks in `src/copy/` (2026-12-15, run by the orchestrator)
**Results:** `auth.en.json` 99 keys, `console.en.json` 178, `en.json` 166, `pages.en.json` 429: all 0 errors, 0 warnings. Default run exits 0. `bad.en.json` still 9 errors and `bad.auth.en.json` still 12 errors (both exit 1). The first run found two lint bugs, now fixed: (1) a capital after `. ` was flagged when the same word also opened the string, because the check used the first match of the word instead of its own position; (2) URL values tripped the vocabulary rule (`social-login` read as "log in"). URL-only values now skip those rules. Product names (Functions, Free, Florida, Fahrenheit) went into each deck's `_meta.properNouns`.

`lint-copy.mjs` gained three optional `_meta` fields so it can check the four build decks (`src/copy/en.json`, `auth.en.json`, `console.en.json`, `pages.en.json`):
- `kind`: `forecast | auth | console | pages` picks the exact-string rules (forecast: NWS link and Open-Meteo attribution; auth: "Continue with Google"). Without it the old logic runs.
- `properNouns`: extra words allowed in capitals mid-sentence (Netlify, GitHub, Approve).
- `caseExempt`: regexes of keys that skip only the Title Case check (guide steps and official page titles in the resources deck).

Wren had no shell, so the orchestrator ran and confirmed the results above.

## How the team uses it
QA runs it in CI on every copy change. Wren owns the decks; engineers never hard-code strings. The Spanish decks stay marked as drafts until a native speaker reviews them.
