# Example 1: console password hash and session cookie

What good looks like (OWASP Password Storage and Session Management cheat sheets):
- **scrypt N=2^17, r=8, p=1**, a 16-byte random salt, parameters stored with the hash, and `timingSafeEqual` comparison.
- Node's default `maxmem` (32 MiB) is too small for these parameters, so the code sets `maxmem`. A test proves the default throws.
- Session cookie `__Host-bd_session=…; Secure; HttpOnly; SameSite=Strict; Path=/`: a new random id at each login, an expiry, an HMAC signature, and invalidation when `SESSION_SECRET` rotates.

Run: `node --test auth.test.ts`

Output (2026-12-11):
```
# hash: scrypt$131072$8$1$f9Y8jltxpBgL8/JMUqkhng…  (373 ms per hash)
# pass 3
# fail 0
```
To create `CONSOLE_PASSWORD_HASH`, run `hashPassword()` once on your own machine and paste the result into Netlify's environment variables. Never commit it.
