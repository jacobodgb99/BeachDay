# Example 2: one guard for every `/api/*` route (401 / 403)

What good looks like (OWASP CSRF Prevention cheat sheet):
- **No session → 401**, for every method.
- For unsafe methods, **`Sec-Fetch-Site` is the primary signal**. Anything except `same-origin` is refused (we trust no sibling sites).
- **Origin fallback is mandatory** when `Sec-Fetch-Site` is missing. A missing Origin on an unsafe method is refused too.
- Error responses are `no-store` JSON with a plain message.

Run: `node --test guard.test.ts`

Output (2026-12-11): `# pass 5 · # fail 0`
