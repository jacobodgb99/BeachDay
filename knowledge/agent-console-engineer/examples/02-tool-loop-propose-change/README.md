# Example 2: the manual tool-use loop with a propose-only tool

What good looks like (rules from "Handle tool calls" and "Define tools"):
- Loop while `stop_reason === "tool_use"`. Each round appends the assistant turn, then **one user turn whose content is only `tool_result` blocks**, matched by `tool_use_id`.
- A denied or invalid call returns `is_error: true` with a short reason. The model then corrects itself (here it drops the `netlify/functions/…` edit).
- Tools use `strict: true`, and `tool_choice` is never forced (forcing returns 400 on Opus 5.5 / Sonnet 5.5).
- `propose_change` **stores** a proposal. It never commits. Paths are checked against allow and deny lists, with size and secret-pattern checks.
- The lists are a regex copy of the authoritative ones in [`docs/security/console-rules.md`](../../../../docs/security/console-rules.md) §3 (security-expert), including the D-007 denies (`console/**`, `src/console/**`, `src/pwa/**`, `src/auth/**`, `auth/**` (the `/auth/` landing's Vite entry `auth/index.html`, review D5), `public/auth/**`, `supabase/**`, `src/types/auth.ts`, `docs/decisions.md`, `docs/security/**`, `tests/security/**`). Content is refused for `sk-ant-`, `github_pat_`, `gh[pousr]_`, private keys, `sb_secret_`, `process.env` in `src/**`, and the Supabase session key (`sb-<ref>-auth-token`) outside `src/auth/**`. The glob matcher and the `service_role` JWT check live in security-expert's example 03.
- `refusal` is handled; rounds are capped; token usage is summed for the budget.

Run: `node --test tools.test.ts` (needs `@anthropic-ai/sdk`; uses a scripted local mock of the Messages API)

Output (2026-12-14, Node 22.23.5):
```
# rounds: 4 proposals: 1 denied: path not allowed: netlify/functions/chat.mts
# pass 3
# fail 0
```

Mutations tried on a scratch copy (each failed a test): dropping the `tests/security/` deny, dropping `sb_secret_` from the content scan, and turning off the session-key rule.
