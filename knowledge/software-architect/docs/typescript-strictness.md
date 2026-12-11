# TypeScript strictness for Beach Day (TSConfig reference)

Sources:
- `strict`: <https://www.typescriptlang.org/tsconfig/#strict>
- `noUncheckedIndexedAccess`: <https://www.typescriptlang.org/tsconfig/#noUncheckedIndexedAccess>

## Quotes
- "The `strict` flag enables a wide range of type checking behavior that results in stronger guarantees of program correctness. Turning this on is equivalent to enabling all of the strict mode family options". The family includes `strictNullChecks`, `noImplicitAny` and `useUnknownInCatchVariables`, among others.
- "Future versions of TypeScript may introduce additional stricter checking under this flag, so upgrades of TypeScript might result in new type errors in your program."
- The reference page (fetched 2026-12) lists `strict` with **"Default: true"**. Still set it explicitly, so older compilers and editors agree.
- `noUncheckedIndexedAccess`: "Turning on `noUncheckedIndexedAccess` will add `undefined` to any un-declared field in the type." It isn't part of `strict`.

## Why it matters here
Open-Meteo returns **parallel arrays** (`hourly.time[i]`, `hourly.wave_height[i]`), and marine values can be `null`. With `noUncheckedIndexedAccess`, `hourly.wave_height[i]` is `number | null | undefined`, so the compiler forces the "missing marine data" branch the UX spec requires (state S7). Example 01 shows the compiler catching it.

## Beach Day `tsconfig` baseline
```jsonc
{
  "compilerOptions": {
    "target": "es2022", "module": "esnext", "moduleResolution": "bundler",
    "strict": true, "noUncheckedIndexedAccess": true, "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true, "noFallthroughCasesInSwitch": true,
    "verbatimModuleSyntax": true, "isolatedModules": true, "skipLibCheck": true, "noEmit": true
  }
}
```
Functions use the same options with `"types": ["node"]`. Write TypeScript that Node's type stripping can run (no enums, namespaces or parameter properties), so examples and scripts run with plain `node file.ts`. `erasableSyntaxOnly: true` enforces that.
