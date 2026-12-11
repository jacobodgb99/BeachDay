# 01 · Typed contracts that make the compiler enforce the UX states

**What good looks like:** shared types in `src/types/contracts.ts` model the real data honestly. Marine wave height is `number | null`, because the UX spec has a "wave data unavailable" state, and the tsconfig (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `erasableSyntaxOnly`) makes forgetting that a compile error. Types vanish at runtime, so each Function boundary also gets a small runtime guard (`parseChatRequest`).

Sources:
- TSConfig `strict`: <https://www.typescriptlang.org/tsconfig/#strict>
- `noUncheckedIndexedAccess` ("will add `undefined` to any un-declared field in the type"): <https://www.typescriptlang.org/tsconfig/#noUncheckedIndexedAccess>
- OWASP LLM cheat sheet (history from the client is untrusted, so `ChatRequest` carries only `conversationId` and `text`): see `knowledge/security-expert/docs/owasp-llm-prompt-injection.md`

## Files
- `tsconfig.json`: the baseline from `../../docs/typescript-strictness.md`.
- `src/types/contracts.ts`: `Beach`, `Hour`, `DayScore`, `ChatRequest`, `ApproveRequest`, plus `parseChatRequest`.
- `src/api/hours.ts`: zips Open-Meteo's parallel arrays. Ragged arrays are skipped, not guessed.
- `must-fail/unsafe-index.ts`: four mistakes that must not compile.
- `check.sh`: runs both compiles and the runtime-guard check.

## Run
From `knowledge/`:
```bash
bash software-architect/examples/01-typed-contracts/check.sh
```
Result when written (2026-12-11, TypeScript 7.0.2): `src` type-checks clean, and `must-fail` fails with exactly the expected errors:
- TS2532 `h[0]` possibly undefined
- TS18047 `waveFt` possibly null
- TS2741 `waveFt` missing
- TS1294 `enum` not allowed under `erasableSyntaxOnly`

The guard accepts 1 valid body and rejects 5 invalid ones. `node` runs `contracts.ts` directly (type stripping), which is why `erasableSyntaxOnly` is on.
