// Vitest: unit, function, auth, security and database tests. Node environment only (no jsdom: Beach Day's logic is pure
// functions and Function handlers; DOM behaviour is proved in a real browser by Playwright, see playwright.config.ts).
// Run: npx vitest run            (everything)      npx vitest run tests/unit/score   (one folder)
// Owner: qa-engineer (Tess). Docs: docs/05-testing-and-accessibility.md section 1.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // One folder per layer (doc 05 section 1): unit (score, api, build, helpers), functions, auth (AUTH-API/ENV/APR/JOB/RED),
    // security (allow-list, secret scan), db (AUTH-RLS in PGlite), contract (recorded Open-Meteo fixtures).
    // Module owners may add tests under tests/unit/<module>/; Tess reviews them.
    include: ["tests/{unit,functions,auth,security,db,contract}/**/*.test.{ts,mts,js,mjs}"],
    // e2e specs are *.spec.ts and belong to Playwright; fixtures are data.
    exclude: ["**/node_modules/**", "tests/e2e/**", "tests/fixtures/**", "tests/reports/**", "dist/**", ".netlify/**"],
    // PGlite (Postgres in WASM) needs a few seconds to start; Function tests use injected fetch and fake time, so 15 s is roomy.
    testTimeout: 15_000,
    hookTimeout: 30_000,
    // A leaked mock or fake clock from one test must never decide another test's result.
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
    // Tests never call the network: a missing mock should fail the test, not hang it.
    passWithNoTests: false,
  },
});
