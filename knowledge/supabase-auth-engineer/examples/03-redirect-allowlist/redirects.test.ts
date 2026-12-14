// Run: node --test redirects.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeRedirectTo, safeNext, lintAllowList, type RedirectPolicy } from './redirects.ts';

const ORIGIN = 'https://beach-day.example';
const policy: RedirectPolicy = { allowedOrigins: [ORIGIN], allowedPaths: ['/auth/callback', '/auth/confirm'] };

test('safeRedirectTo accepts the exact callback URLs (query kept, fragment never)', () => {
  assert.equal(safeRedirectTo(`${ORIGIN}/auth/callback`, policy), `${ORIGIN}/auth/callback`);
  assert.equal(safeRedirectTo(`${ORIGIN}/auth/confirm?from=email`, policy), `${ORIGIN}/auth/confirm?from=email`);
  assert.equal(safeRedirectTo(`${ORIGIN}:443/auth/callback`, policy), `${ORIGIN}/auth/callback`); // default port normalised
});

test('safeRedirectTo rejects open-redirect and look-alike attempts', () => {
  const attempts: unknown[] = [
    'https://evil.example/auth/callback',
    `${ORIGIN}.evil.example/auth/callback`,            // suffix trick
    'https://beach-day.example@evil.example/auth/callback', // userinfo trick
    `https://evil.example/auth/callback?x=${ORIGIN}`,
    `${ORIGIN}/auth/callback#access_token=abc`,        // fragment
    `${ORIGIN}/auth/callback/../../evil`,              // resolved to /evil: not an allowed path
    `${ORIGIN}/auth/callback/`,                        // not the exact path
    `${ORIGIN}/other`,
    'http://beach-day.example/auth/callback',          // not https
    `${ORIGIN}\\auth\\callback`,                        // backslashes: parsers read them as slashes
    'https://user:pass@beach-day.example/auth/callback', // userinfo on the right host
    `${ORIGIN}/auth/call\tback`,                        // a tab the parser would silently remove
    `${ORIGIN}/auth/callback\r\nLocation: https://evil.example`,
    'javascript:alert(1)', 'data:text/html,hi', '//evil.example/auth/callback', '/auth/callback', '',
    null, undefined, 42, {}, 'https://' + 'a'.repeat(3000),
  ];
  for (const a of attempts) assert.equal(safeRedirectTo(a, policy), null, `should reject: ${String(a).slice(0, 80)}`);
});

test('safeRedirectTo has no localhost exception (AUTH-RED-04)', () => {
  for (const u of ['http://localhost:5173/auth/callback', 'https://localhost/auth/callback', 'http://127.0.0.1:5173/auth/confirm', 'http://localhost.evil.example/auth/callback'])
    assert.equal(safeRedirectTo(u, policy), null, u);
  // even if someone put localhost into the policy by mistake, http is still refused
  assert.equal(safeRedirectTo('http://localhost:5173/auth/callback', { ...policy, allowedOrigins: ['http://localhost:5173'] }), null);
});

test('safeNext keeps same-origin paths', () => {
  assert.equal(safeNext('/console/', ORIGIN), '/console/');
  assert.equal(safeNext('/console/?tab=agents', ORIGIN), '/console/?tab=agents');
  assert.equal(safeNext(undefined, ORIGIN), '/');
  assert.equal(safeNext('', ORIGIN, '/console/'), '/console/');
});

test('safeNext rejects off-site and obfuscated destinations (falls back)', () => {
  const attempts = [
    'https://evil.example', '//evil.example', '///evil.example', '/\\evil.example', '\\\\evil.example',
    '/\t/evil.example', '/\n/evil.example', '/%2f%2fevil.example', '/%5cevil.example',
    'javascript:alert(1)', 'evil.example', 'console/', '/%zz', '/' + 'a'.repeat(600),
  ];
  for (const a of attempts) assert.equal(safeNext(a, ORIGIN), '/', `should reject: ${JSON.stringify(a).slice(0, 80)}`);
});

test('lintAllowList accepts the production list', () => {
  assert.deepEqual(lintAllowList([`${ORIGIN}/auth/callback`, `${ORIGIN}/auth/confirm`], { productionOrigin: ORIGIN }), []);
});

test('lintAllowList flags every wildcard (even a lone *), localhost, http and foreign origins', () => {
  const bad = [
    '*',                                               // a single star is still a wildcard
    '**',
    `${ORIGIN}/*`,
    `${ORIGIN}/auth/*`,
    `${ORIGIN}/auth/confirm?x=*`,
    'https://*.beach-day.example/auth/callback',
    `${ORIGIN}/auth/call?back`,
    `${ORIGIN}/auth/[!x]allback`,
    'http://localhost:3000/auth/callback',               // no localhost exception
    'http://localhost:3000/**',
    'https://localhost/auth/callback',
    'http://127.0.0.1:5173/auth/confirm',
    'https://**--my_org.netlify.app/**',
    `${ORIGIN}/**`,
    `${ORIGIN.replace('https', 'http')}/auth/callback`,
    `${ORIGIN}.evil.example/auth/callback`,
    ORIGIN,
  ];
  const flagged = new Set(lintAllowList(bad, { productionOrigin: ORIGIN }).map((f) => f.entry));
  for (const b of bad) assert.ok(flagged.has(b), `should flag: ${b}`);
});

test('lintAllowList reports a wildcard as a wildcard (not as a parse error)', () => {
  for (const w of ['*', `${ORIGIN}/*`]) {
    const f = lintAllowList([w], { productionOrigin: ORIGIN });
    assert.equal(f.length, 1);
    assert.match(f[0].problem, /wildcard/);
  }
});
