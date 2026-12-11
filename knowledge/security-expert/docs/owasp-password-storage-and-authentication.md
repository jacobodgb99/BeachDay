# Password storage and the console login (OWASP)

Sources:
- OWASP Password Storage Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html>
- OWASP Authentication Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html>
- Node.js `crypto.scrypt`: <https://nodejs.org/api/crypto.html>

## Hashing (quotes)
- "Use Argon2id with a minimum configuration of 19 MiB of memory, an iteration count of 2, and 1 degree of parallelism."
- "If Argon2id is not available, use scrypt with a minimum CPU/memory cost parameter of (2^17), a minimum block size of 8 (1024 bytes), and a parallelization parameter of 1."
- "A unique salt must be added to each password."

## Beach Day choice
Node's built-in `crypto` has scrypt and no Argon2id, so we use **scrypt N = 2^17, r = 8, p = 1**, a 16-byte random salt and a 64-byte key. Notes:
- scrypt needs ≈ 128 × N × r bytes = **128 MiB**. Node's default `maxmem` is 32 MiB, so pass `maxmem: 256 * 1024 * 1024`, or the call throws. A Netlify Function has 1 GB.
- Store `CONSOLE_PASSWORD_HASH` as `scrypt$N$r$p$saltB64$hashB64`, so the parameters can change later.
- Compare with `crypto.timingSafeEqual`.
- Hashing takes ~0.3–0.5 s, which also slows guessing. Combine it with the login rate limit and a lockout.

## Login behaviour (Authentication cheat sheet themes)
- One generic error message ("Wrong password"), whatever went wrong.
- Throttle by IP (Netlify rate-limit rule, 5/min on `/api/session`) and lock out after repeated failures (Blobs counter).
- Allow paste and password managers (also WCAG 3.3.8).
- Log failures without the submitted password.
See `examples/01-password-and-session`.
