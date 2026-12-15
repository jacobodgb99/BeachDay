#!/usr/bin/env bash
# Re-runs every runnable example in knowledge/ and prints one PASS/FAIL line per check.
# Needs Node 22+, plus these dev packages resolvable from knowledge/node_modules: @playwright/test,
# @axe-core/playwright, vitest, typescript, yaml, @anthropic-ai/sdk, @netlify/blobs, @netlify/functions,
# @types/node, @electric-sql/pglite, jose, @supabase/supabase-js, @supabase/auth-js, rolldown. It also needs a Chromium for Playwright. No real network calls are made
# (the Open-Meteo example's --live mode is not run here).
# "expect-fail" checks prove a guard bites: they pass when the command exits non-zero.
set -u
cd "$(dirname "$0")"
pass=0; fail=0
run() { # run <label> <expect: ok|fail> <dir> <command...>
  local label="$1" expect="$2" dir="$3"; shift 3
  ( cd "$dir" && "$@" ) >/tmp/knowledge-run.log 2>&1; local code=$?
  if { [ "$expect" = ok ] && [ $code -eq 0 ]; } || { [ "$expect" = fail ] && [ $code -ne 0 ]; }; then
    pass=$((pass+1)); printf 'PASS  %s\n' "$label"
  else
    fail=$((fail+1)); printf 'FAIL  %s (exit %s)\n' "$label" "$code"; tail -15 /tmp/knowledge-run.log | sed 's/^/      /'
  fi
}
K="$PWD"
PW="npx playwright test --trace off --reporter=line"

run "open-meteo 01 parse fixtures"            ok   open-meteo-integration-expert/examples/01-build-and-parse-requests node run.ts
run "open-meteo 02 score a day"               ok   open-meteo-integration-expert/examples/02-score-a-day node --test score.test.ts
run "open-meteo 03 network-first cache"       ok   open-meteo-integration-expert/examples/03-network-first-cache node --test network-first.test.ts
run "pwa 01 manifest check"                   ok   mobile-pwa-expert/examples/01-manifest-check node check-manifest.mjs
run "pwa 02 offline + update flow"            ok   mobile-pwa-expert/examples/02-offline-and-update-flow node sw.test.mjs
run "pwa 03 auth-safe service worker"         ok   mobile-pwa-expert/examples/03-auth-safe-service-worker node auth-sw.test.mjs
run "pwa 03 naive worker is rejected"         fail mobile-pwa-expert/examples/03-auth-safe-service-worker node auth-sw.test.mjs --naive
run "console 01 SSE chat relay"               ok   agent-console-engineer/examples/01-sse-chat-relay node --test chat.test.ts
run "console 02 tool loop"                    ok   agent-console-engineer/examples/02-tool-loop-propose-change node --test tools.test.ts
run "console 03 atomic commit"                ok   agent-console-engineer/examples/03-atomic-commit-git-data-api node --test commit.test.ts
run "security 01 approve gate"                ok   security-expert/examples/01-approve-gate node --test approve-gate.test.ts
run "security 01 job MAC"                     ok   security-expert/examples/01-approve-gate node --test job-mac.test.ts
run "security 02 CSRF/origin guard"          ok   security-expert/examples/02-request-guard-csrf-origin node --test guard.test.ts
run "security 03 allow-list + scan"           ok   security-expert/examples/03-path-allowlist-and-secret-scan node --test allowlist.test.ts
run "security tsc (gate, MAC, guard, scan)"   ok   security-expert/examples npx tsc --noEmit --ignoreConfig --strict --allowImportingTsExtensions --module esnext --moduleResolution bundler --target es2022 --skipLibCheck --types node 01-approve-gate/approve-gate.ts 01-approve-gate/approve-gate.test.ts 01-approve-gate/job-mac.ts 01-approve-gate/job-mac.test.ts 02-request-guard-csrf-origin/guard.ts 02-request-guard-csrf-origin/guard.test.ts 03-path-allowlist-and-secret-scan/allowlist.ts 03-path-allowlist-and-secret-scan/allowlist.test.ts 03-path-allowlist-and-secret-scan/scan-dist.ts 03-path-allowlist-and-secret-scan/check-imports.ts
run "netlify 01 toml + ignore build"          ok   netlify-engineer/examples/01-netlify-toml-and-ignore bash test-ignore.sh
run "netlify 02 function guards"              ok   netlify-engineer/examples/02-function-guards node --test guards.test.ts
run "netlify 02 function guards (tsc)"        ok   . npx tsc --noEmit --ignoreConfig --strict --allowImportingTsExtensions --module nodenext --target es2022 --skipLibCheck --types node netlify-engineer/examples/02-function-guards/approve.ts netlify-engineer/examples/02-function-guards/guards.ts netlify-engineer/examples/02-function-guards/guards.test.ts
run "netlify 03 blobs idempotent job"         ok   netlify-engineer/examples/03-blobs-idempotent-job node --test jobs.test.ts
run "netlify 04 headers lint + build"         ok   netlify-engineer/examples/04-headers-and-csp node --test headers.test.mjs
run "netlify 04 csp + auth flows in Chromium" ok   netlify-engineer/examples/04-headers-and-csp node csp-browser.test.mjs
run "netlify 04 csp without Supabase must fail" fail netlify-engineer/examples/04-headers-and-csp node csp-browser.test.mjs --broken
run "qa 01 e2e mocked forecast"               ok   . $PW -c qa-engineer/examples/01-e2e-mocked-forecast/playwright.config.ts --project android --project desktop
run "qa 02 axe scan"                          ok   . $PW -c qa-engineer/examples/02-axe-accessibility-scan/playwright.config.ts
run "qa 03 vitest"                            ok   . npx vitest run --root qa-engineer/examples/03-vitest-unit-fake-time
run "qa 04 auth e2e (Supabase mocked)"        ok   . $PW -c qa-engineer/examples/04-e2e-auth-mocked-supabase/playwright.config.ts
run "qa 04 broken sign-in must fail"          fail . env BROKEN=1 $PW -c qa-engineer/examples/04-e2e-auth-mocked-supabase/playwright.config.ts
run "sable 01 contrast check"                 ok   ui-designer-apple-liquid-glass/examples/01-tokens-contrast-check node check-contrast.mjs
run "sable 01 first draft must fail"          fail ui-designer-apple-liquid-glass/examples/01-tokens-contrast-check node check-contrast.mjs tokens.first-draft-failing.css
run "sable 02 glass tab bar"                  ok   . $PW -c ui-designer-apple-liquid-glass/examples/02-glass-tab-bar/playwright.config.ts
run "wren 02 copy lint"                       ok   ux-designer-apple-hig/examples/02-copy-deck-lint node lint-copy.mjs
run "wren 02 bad deck must fail"              fail ux-designer-apple-hig/examples/02-copy-deck-lint node lint-copy.mjs bad.en.json
run "wren 02 bad auth deck must fail"         fail ux-designer-apple-hig/examples/02-copy-deck-lint node lint-copy.mjs bad.auth.en.json
run "wren 03 targets, focus, sheet"           ok   . $PW -c ux-designer-apple-hig/examples/03-targets-focus-and-sheet/playwright.config.ts
run "frontend 01 safe score card"             ok   . $PW -c frontend-engineer/examples/01-safe-score-card/playwright.config.ts
run "frontend 01 sink scanner on unsafe file" fail frontend-engineer/examples/01-safe-score-card node check-no-html-sinks.mjs tests/fixtures/unsafe.js
run "frontend 02 accessible chart"            ok   . $PW -c frontend-engineer/examples/02-accessible-hourly-chart/playwright.config.ts
run "architect 01 typed contracts"            ok   software-architect/examples/01-typed-contracts bash check.sh
run "architect 02 ADR lint"                   ok   software-architect/examples/02-decision-record node lint-adr.mjs ADR-006-claude-billing-off-ai-gateway.md
run "orchestrator 01 plan validator"          ok   orchestrator/examples/01-parallel-plan node validate-plan.mjs
run "orchestrator 02 handoff routing"         ok   orchestrator/examples/02-handoff-routing node route-needs.mjs
run "meta 01 validator (sample)"              ok   meta-agent-builder/examples/01-agent-and-skill-validator node validate-agents.mjs sample
run "meta 01 validator (this repo's agents)"  ok   meta-agent-builder/examples/01-agent-and-skill-validator node validate-agents.mjs
run "meta 02 eval: good answers"              ok   meta-agent-builder/examples/02-agent-eval node grade.mjs eval-open-meteo-expert.json responses-good.json
run "meta 02 eval: drifted answers must fail" fail meta-agent-builder/examples/02-agent-eval node grade.mjs eval-open-meteo-expert.json responses-drifted.json
run "supabase-auth 01 profiles + RLS (PGlite)"   ok   supabase-auth-engineer/examples/01-profiles-rls-pglite node --test rls.test.ts
run "supabase-auth 01 broken policy must fail"  fail supabase-auth-engineer/examples/01-profiles-rls-pglite env EXTRA_SQL=broken-policy.sql node --test rls.test.ts
run "supabase-auth 02 function guard (jose)"    ok   supabase-auth-engineer/examples/02-function-guard-jwt node --test guard.test.ts
run "supabase-auth 03 redirect checks"          ok   supabase-auth-engineer/examples/03-redirect-allowlist node --test redirects.test.ts
run "supabase-auth 03 good allow-list"          ok   supabase-auth-engineer/examples/03-redirect-allowlist node lint-allowlist.ts allowlist.good.txt
run "supabase-auth 03 bad allow-list must fail" fail supabase-auth-engineer/examples/03-redirect-allowlist node lint-allowlist.ts allowlist.bad.txt
run "supabase-auth tsc (guard, redirects, rls)" ok   . npx tsc --noEmit --ignoreConfig --strict --allowImportingTsExtensions --module esnext --moduleResolution bundler --target es2022 --skipLibCheck --types node supabase-auth-engineer/examples/02-function-guard-jwt/guard.ts supabase-auth-engineer/examples/02-function-guard-jwt/guard.test.ts supabase-auth-engineer/examples/03-redirect-allowlist/redirects.ts supabase-auth-engineer/examples/03-redirect-allowlist/redirects.test.ts supabase-auth-engineer/examples/03-redirect-allowlist/lint-allowlist.ts supabase-auth-engineer/examples/01-profiles-rls-pglite/rls.test.ts

find . -name test-results -type d -prune -exec rm -rf {} + 2>/dev/null
echo "----"; echo "$pass passed, $fail failed"
[ $fail -eq 0 ]
