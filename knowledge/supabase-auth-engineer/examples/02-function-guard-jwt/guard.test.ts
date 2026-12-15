// Run: node --test guard.test.ts
// No network: keys are generated locally (ES256), the Supabase Data API is a small in-memory mock.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, exportJWK, SignJWT, createLocalJWKSet, jwtVerify, type JWK, type CryptoKey } from 'jose';
import { createClient } from '@supabase/supabase-js';
import { requireSuperAdmin, forbiddenSupabaseEnv, publicPairProblem, supabaseProjectOrigin, remoteJwks, toResponse, ALLOWED_ALGS, type GuardCode, type GuardConfig, type GuardResult } from './guard.ts';

const URL_ = 'https://abcdefghijklmnop.supabase.co';
const ISS = `${URL_}/auth/v1`;
const PUBLISHABLE = 'sb_publishable_EXAMPLEEXAMPLEEXAMPLE';
const LEAD = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const NOBODY = '33333333-3333-4333-8333-333333333333';
const SESSION = '44444444-4444-4444-8444-444444444444';
const NIL = '00000000-0000-0000-0000-000000000000';
const CODES: GuardCode[] = ['no_token', 'invalid_token', 'not_super_admin', 'auth_unavailable', 'misconfigured'];
const PROFILES: Record<string, string> = { [LEAD]: 'super_admin', [USER]: 'user' };

let good: { key: CryptoKey; jwk: JWK };
let attacker: { key: CryptoKey; jwk: JWK };
let jwks: ReturnType<typeof createLocalJWKSet>;

const makeKey = async (kid: string) => {
  const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true });
  return { key: privateKey, jwk: { ...(await exportJWK(publicKey)), kid, alg: 'ES256', use: 'sig' } as JWK };
};
before(async () => {
  good = await makeKey('signing-key-1');
  attacker = await makeKey('signing-key-1'); // same kid, different key: a classic forgery attempt
  jwks = createLocalJWKSet({ keys: [good.jwk] });
});

interface Mint { sub?: string; iss?: string; aud?: string; exp?: number | string; key?: CryptoKey; kid?: string; extra?: Record<string, unknown>; }
const mint = (o: Mint = {}) =>
  new SignJWT({ role: 'authenticated', aal: 'aal1', session_id: SESSION, ...o.extra })
    .setProtectedHeader({ alg: 'ES256', kid: o.kid ?? 'signing-key-1', typ: 'JWT' })
    .setIssuer(o.iss ?? ISS).setAudience(o.aud ?? 'authenticated').setSubject(o.sub ?? LEAD)
    .setIssuedAt().setExpirationTime(o.exp ?? '1h').sign(o.key ?? good.key);
/** The key set in the shape supabase-js expects (its JWK type requires `kty` and `key_ops`, as in Supabase's own JWKS). */
const supabaseJwks = () => ({ keys: [{ ...good.jwk, kty: good.jwk.kty as string, key_ops: ['verify'] }] });
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** A tiny stand-in for PostgREST + RLS + the Auth server. Records every request it receives. */
function mockSupabase() {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(new Headers(init?.headers));
    calls.push({ url, headers });
    if (url.includes('/auth/v1/user')) return new Response('{"msg":"invalid JWT"}', { status: 401 });
    if (headers.apikey !== PUBLISHABLE) return new Response('{}', { status: 401 });
    const bearer = /^Bearer (.+)$/.exec(headers.authorization ?? '')?.[1];
    if (!bearer) return new Response('[]', { status: 200 }); // anon: RLS shows nothing
    let sub: string;
    try { sub = (await jwtVerify(bearer, jwks, { issuer: ISS, audience: 'authenticated' })).payload.sub!; }
    catch { return new Response('{"message":"JWT invalid"}', { status: 401 }); }
    const id = new globalThis.URL(url).searchParams.get('id')?.replace('eq.', '');
    const rows = id === sub && PROFILES[sub] ? [{ role: PROFILES[sub] }] : []; // RLS: own row only
    const single = (headers.accept ?? '').includes('vnd.pgrst.object+json'); // supabase-js .single()
    if (single && rows.length !== 1) return new Response('{"code":"PGRST116"}', { status: 406 });
    return new Response(JSON.stringify(single ? rows[0] : rows), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { fn, calls };
}

const cfg = (over: Partial<GuardConfig> = {}): GuardConfig => ({
  supabaseUrl: URL_, publishableKey: PUBLISHABLE, jwks, env: { VITE_SUPABASE_URL: URL_, VITE_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE }, ...over,
});
const call = (authorization: string | null, over: Partial<GuardConfig> = {}) => {
  const m = mockSupabase();
  const req = new Request('https://beach.example/api/agents', { headers: authorization === null ? {} : { authorization } });
  return requireSuperAdmin(req, cfg({ fetch: m.fn, ...over })).then((r) => ({ r, calls: m.calls }));
};
/** Every denial carries a contract code; `detail` (log only) can be matched to prove WHY it was denied. */
const expectDeny = (r: GuardResult, status: number, code: GuardCode, detail?: RegExp) => {
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.status, status);
    assert.equal(r.code, code);
    assert.ok(CODES.includes(r.code));
    if (detail) assert.match(r.detail ?? '', detail);
  }
};

// ---------- 401: the token itself is not acceptable ----------
test('no Authorization header -> 401 no_token', async () => expectDeny((await call(null)).r, 401, 'no_token'));
test('wrong scheme (Basic) -> 401 invalid_token', async () => expectDeny((await call('Basic dXNlcjpwYXNz')).r, 401, 'invalid_token'));
test('malformed token (not three base64url parts) -> 401', async () => {
  for (const bad of ['Bearer abc', 'Bearer a.b', 'Bearer a.b.c.d', 'Bearer ', 'Bearer a b c']) expectDeny((await call(bad)).r, 401, 'invalid_token');
});
test('three parts that are not JWT JSON -> 401', async () => expectDeny((await call('Bearer aaaa.bbbb.cccc')).r, 401, 'invalid_token'));
test('expired token -> 401', async () => {
  const t = await mint({ exp: Math.floor(Date.now() / 1000) - 120 });
  expectDeny((await call(`Bearer ${t}`)).r, 401, 'invalid_token');
});
test('wrong issuer -> 401 (another Supabase project, or any other issuer)', async () => {
  for (const iss of ['https://other.supabase.co/auth/v1', 'https://evil.example/auth/v1', 'supabase', ISS + '/'])
    expectDeny((await call(`Bearer ${await mint({ iss })}`)).r, 401, 'invalid_token');
});
test('wrong audience -> 401', async () => {
  for (const aud of ['anon', 'service_role', 'other-app'])
    expectDeny((await call(`Bearer ${await mint({ aud })}`)).r, 401, 'invalid_token');
});
test('role claim other than authenticated -> 401 (anon / service_role style tokens)', async () => {
  for (const role of ['anon', 'service_role', 'supabase_admin'])
    expectDeny((await call(`Bearer ${await mint({ extra: { role } })}`)).r, 401, 'invalid_token', /role/);
});
test('anonymous sign-in user -> 401 (is_anonymous: true)', async () =>
  expectDeny((await call(`Bearer ${await mint({ extra: { is_anonymous: true } })}`)).r, 401, 'invalid_token', /anonymous/));
test('subject that is not a UUID -> 401', async () =>
  expectDeny((await call(`Bearer ${await mint({ sub: "1' or '1'='1" })}`)).r, 401, 'invalid_token', /sub/));
test('session_id missing, malformed or the nil UUID -> 401 with no network call (F-02)', async () => {
  for (const session_id of [undefined, 'a-session', NIL, NIL.toUpperCase(), 12345, '', `${SESSION} `, `${SESSION}0`, ['x'], null]) {
    const { r, calls } = await call(`Bearer ${await mint({ extra: { session_id } })}`);
    expectDeny(r, 401, 'invalid_token', /session_id/);
    assert.equal(calls.length, 0);
  }
});
test('a real session_id is accepted and returned to the caller', async () => {
  const { r } = await call(`Bearer ${await mint({ extra: { session_id: SESSION.toUpperCase() } })}`);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.sessionId, SESSION.toUpperCase());
});
test('signed by a different key with the same kid -> 401', async () =>
  expectDeny((await call(`Bearer ${await mint({ key: attacker.key })}`)).r, 401, 'invalid_token'));
test('unknown kid -> 401', async () =>
  expectDeny((await call(`Bearer ${await mint({ kid: 'nope' })}`)).r, 401, 'invalid_token'));
test('payload swapped after signing -> 401', async () => {
  const [h, , s] = (await mint({ sub: USER })).split('.');
  const forgedPayload = b64({ iss: ISS, aud: 'authenticated', role: 'authenticated', sub: LEAD, exp: Math.floor(Date.now() / 1000) + 3600 });
  expectDeny((await call(`Bearer ${h}.${forgedPayload}.${s}`)).r, 401, 'invalid_token');
});

test('alg none (unsigned) -> 401 with no network call', async () => {
  const t = `${b64({ alg: 'none', typ: 'JWT', kid: 'signing-key-1' })}.${b64({ iss: ISS, aud: 'authenticated', role: 'authenticated', sub: LEAD, exp: 4102444800 })}.x`;
  const { r, calls } = await call(`Bearer ${t}`);
  expectDeny(r, 401, 'invalid_token', /alg/);
  assert.equal(calls.length, 0);
});
test('RS256 is not accepted either: ES256 only (F-04), rejected from the header with no network call', async () => {
  assert.deepEqual(ALLOWED_ALGS, ['ES256']);
  const rsa = await generateKeyPair('RS256', { extractable: true });
  const t = await new SignJWT({ role: 'authenticated', session_id: SESSION }).setProtectedHeader({ alg: 'RS256', kid: 'signing-key-1' })
    .setIssuer(ISS).setAudience('authenticated').setSubject(LEAD).setExpirationTime('1h').sign(rsa.privateKey);
  const { r, calls } = await call(`Bearer ${t}`);
  expectDeny(r, 401, 'invalid_token', /alg/);
  assert.equal(calls.length, 0);
});
test('HS256 confusion (public key used as HMAC secret) -> 401 with no network call', async () => {
  const secret = new TextEncoder().encode(JSON.stringify(good.jwk)); // the attacker knows the public key
  const t = await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256', kid: 'signing-key-1' })
    .setIssuer(ISS).setAudience('authenticated').setSubject(LEAD).setExpirationTime('1h').sign(secret);
  const { r, calls } = await call(`Bearer ${t}`);
  expectDeny(r, 401, 'invalid_token', /alg/);
  assert.equal(calls.length, 0);
});
test('HS256 with no kid -> 401', async () => {
  const t = await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISS).setAudience('authenticated').setSubject(LEAD).setExpirationTime('1h').sign(new TextEncoder().encode('x'.repeat(40)));
  expectDeny((await call(`Bearer ${t}`)).r, 401, 'invalid_token', /alg/);
});

// ---------- 403 / 200: the token is fine, the role decides ----------
test('valid token, role user -> 403', async () =>
  expectDeny((await call(`Bearer ${await mint({ sub: USER })}`)).r, 403, 'not_super_admin'));
test('valid token, no profile row -> 403 not_super_admin (same code as a plain user, D1)', async () =>
  expectDeny((await call(`Bearer ${await mint({ sub: NOBODY })}`)).r, 403, 'not_super_admin'));
test('valid token, role super_admin -> 200 with the user id', async () => {
  const { r } = await call(`Bearer ${await mint({ sub: LEAD })}`);
  assert.deepEqual(r, { ok: true, userId: LEAD, role: 'super_admin', sessionId: SESSION });
});
test('a forged role in user_metadata, app_metadata or a custom claim does not make a user an admin -> 403', async () => {
  const extra = { user_metadata: { role: 'super_admin' }, app_metadata: { role: 'super_admin' }, user_role: 'super_admin', roles: ['super_admin'] };
  expectDeny((await call(`Bearer ${await mint({ sub: USER, extra })}`)).r, 403, 'not_super_admin');
});
test('the role is read from profiles with the CALLER token and the publishable key only', async () => {
  const t = await mint({ sub: LEAD });
  const { calls } = await call(`Bearer ${t}`);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers.authorization, `Bearer ${t}`);
  assert.equal(calls[0].headers.apikey, PUBLISHABLE);
  assert.match(calls[0].url, /\/rest\/v1\/profiles\?select=role&id=eq\.1{8}-/);
  assert.ok(!JSON.stringify(calls).includes('sb_secret_'));
});
test('the same query through supabase-js (accessToken option) sends the same two headers', async () => {
  const t = await mint({ sub: LEAD });
  const m = mockSupabase();
  const sb = createClient(URL_, PUBLISHABLE, { accessToken: async () => t, global: { fetch: m.fn } });
  const { data } = await sb.from('profiles').select('role').eq('id', LEAD).single();
  assert.deepEqual(data, { role: 'super_admin' });
  assert.equal(m.calls[0].headers.authorization, `Bearer ${t}`);
  assert.equal(m.calls[0].headers.apikey, PUBLISHABLE);
});

// ---------- fail closed ----------
test('Supabase unreachable (paused project, network error) -> 503, never 200', async () => {
  const boom = (async () => { throw new TypeError('fetch failed'); }) as typeof fetch;
  expectDeny((await call(`Bearer ${await mint()}`, { fetch: boom })).r, 503, 'auth_unavailable');
});
test('Supabase answers 5xx or garbage -> 503', async () => {
  const t = await mint();
  expectDeny((await call(`Bearer ${t}`, { fetch: (async () => new Response('x', { status: 503 })) as typeof fetch })).r, 503, 'auth_unavailable');
  expectDeny((await call(`Bearer ${t}`, { fetch: (async () => new Response('<html>', { status: 200 })) as typeof fetch })).r, 503, 'auth_unavailable');
});
test('Data API rejects the token (key revoked after our local check) -> 401', async () => {
  const t = await mint();
  expectDeny((await call(`Bearer ${t}`, { fetch: (async () => new Response('{}', { status: 401 })) as typeof fetch })).r, 401, 'invalid_token');
});
test('an unexpected response shape (two rows, or a non-array) -> 403', async () => {
  const t = await mint();
  for (const body of ['[{"role":"super_admin"},{"role":"user"}]', '{"role":"super_admin"}', '[{"role":["super_admin"]}]'])
    expectDeny((await call(`Bearer ${t}`, { fetch: (async () => new Response(body, { status: 200 })) as typeof fetch })).r, 403, 'not_super_admin');
});

// ---------- the secret key must not exist (canonical env rule, F-03) ----------
test('SUPABASE_SECRET_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_SERVICE_KEY -> 500 misconfigured even for a valid super_admin token', async () => {
  const t = await mint({ sub: LEAD });
  for (const name of ['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_KEY'])
    expectDeny((await call(`Bearer ${t}`, { env: { [name]: 'anything' } })).r, 500, 'misconfigured', new RegExp(name));
});
test('a forbidden NAME fails even when the value is empty (F-03)', async () => {
  const t = await mint({ sub: LEAD });
  for (const name of ['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_JWT_SECRET', 'VITE_SUPABASE_SERVICE_KEY', 'NEXT_PUBLIC_SUPABASE_SECRET', 'MY_SERVICE_ROLE', 'supabase_service_role_key'])
    for (const value of ['', undefined])
      expectDeny((await call(`Bearer ${t}`, { env: { [name]: value } as Record<string, string | undefined> })).r, 500, 'misconfigured');
});
test('a value that CONTAINS sb_secret_ fails under any name, not only one that starts with it', async () => {
  const t = await mint();
  for (const value of ['sb_secret_EXAMPLEEXAMPLE', 'key=sb_secret_EXAMPLEEXAMPLE', ' sb_secret_EXAMPLE', 'Bearer sb_secret_EXAMPLE'])
    expectDeny((await call(`Bearer ${t}`, { env: { MY_HELPER_KEY: value } })).r, 500, 'misconfigured', /MY_HELPER_KEY/);
});
test('a legacy service_role JWT under any name -> 500', async () => {
  const legacy = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: 'supabase', ref: 'abcdefghijklmnop', role: 'service_role' })}.sig`;
  expectDeny((await call(`Bearer ${await mint()}`, { env: { SOMETHING: legacy } })).r, 500, 'misconfigured', /SOMETHING/);
});
test('SUPABASE_JWT_SECRET (the legacy shared HS256 secret) -> 500 even for a valid super_admin token (AUTH-ENV-01)', async () => {
  const t = await mint({ sub: LEAD });
  expectDeny((await call(`Bearer ${t}`, { env: { SUPABASE_JWT_SECRET: 'x' } })).r, 500, 'misconfigured');
  assert.deepEqual(forbiddenSupabaseEnv({ SUPABASE_JWT_SECRET: 'super-secret-value' }), ['SUPABASE_JWT_SECRET']);
});
test('a bad public pair -> 500 misconfigured (AUTH-ENV-04): key must be sb_publishable_, URL must be https://<ref>.supabase.co', async () => {
  const t = await mint({ sub: LEAD });
  const anonJwt = `${b64({ alg: 'HS256' })}.${b64({ iss: 'supabase', role: 'anon' })}.sig`;
  for (const bad of ['', 'sb_secret_EXAMPLEEXAMPLE', 'sb_publishable_', 'sb_publishable_short', anonJwt, 'publishable', ' sb_publishable_EXAMPLEEXAMPLE'])
    expectDeny((await call(`Bearer ${t}`, { publishableKey: bad })).r, 500, 'misconfigured');
  // the public env vars are checked too, even when the values passed in are fine
  expectDeny((await call(`Bearer ${t}`, { env: { VITE_SUPABASE_PUBLISHABLE_KEY: anonJwt } })).r, 500, 'misconfigured');
  expectDeny((await call(`Bearer ${t}`, { env: { VITE_SUPABASE_URL: 'http://abcdefghijklmnop.supabase.co' } })).r, 500, 'misconfigured');
  for (const url of ['http://abcdefghijklmnop.supabase.co', 'https://evil.example', `${URL_}/`, `${URL_}/auth/v1`, 'https://a.b.supabase.co', '', 'not a url'])
    expectDeny((await call(`Bearer ${t}`, { supabaseUrl: url })).r, 500, 'misconfigured');
  assert.equal(publicPairProblem(URL_, PUBLISHABLE), null);
  assert.equal(publicPairProblem(URL_, undefined), 'publishable key missing');
  assert.ok(!String(publicPairProblem(URL_, 'sb_secret_SHOULD_NOT_APPEAR')).includes('SHOULD_NOT_APPEAR'));
  assert.equal(supabaseProjectOrigin(URL_), URL_);
});
test('the public pair is fine: publishable key and URL in the environment', () => {
  assert.deepEqual(forbiddenSupabaseEnv({ VITE_SUPABASE_URL: URL_, VITE_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE, NODE_ENV: 'production' }), []);
  const anonJwt = `${b64({ alg: 'HS256' })}.${b64({ iss: 'supabase', role: 'anon' })}.sig`;
  assert.deepEqual(forbiddenSupabaseEnv({ LEGACY_ANON: anonJwt }), []); // anon is public by design (legacy key)
});
test('forbiddenSupabaseEnv reports names, never values; the response never carries even the names', async () => {
  const out = forbiddenSupabaseEnv({ SUPABASE_SECRET_KEY: 'sb_secret_SHOULD_NOT_APPEAR' });
  assert.deepEqual(out, ['SUPABASE_SECRET_KEY']);
  assert.ok(!JSON.stringify(out).includes('SHOULD_NOT_APPEAR'));
  const { r } = await call(`Bearer ${await mint()}`, { env: { SUPABASE_SECRET_KEY: 'sb_secret_SHOULD_NOT_APPEAR' } });
  assert.ok(!r.ok && !String(r.detail).includes('SHOULD_NOT_APPEAR'));
  const body = JSON.stringify(await toResponse(r)!.json());
  assert.equal(body, '{"error":"misconfigured"}');
});

// ---------- responses: contract codes only (D1, D2) ----------
test('toResponse: the body is {"error": <contract code>} and nothing else; detail never leaks; 401 carries WWW-Authenticate', async () => {
  const cases: [GuardResult, number, GuardCode][] = [
    [{ ok: false, status: 401, code: 'no_token' }, 401, 'no_token'],
    [{ ok: false, status: 401, code: 'invalid_token', detail: 'signature, exp, iss or aud' }, 401, 'invalid_token'],
    [{ ok: false, status: 403, code: 'not_super_admin', detail: 'profile rows: not exactly one' }, 403, 'not_super_admin'],
    [{ ok: false, status: 503, code: 'auth_unavailable', detail: 'data api status 503' }, 503, 'auth_unavailable'],
    [{ ok: false, status: 500, code: 'misconfigured', detail: 'forbidden variable(s): SUPABASE_SECRET_KEY' }, 500, 'misconfigured'],
  ];
  for (const [r, status, code] of cases) {
    const res = toResponse(r)!;
    assert.equal(res.status, status);
    assert.deepEqual(await res.json(), { error: code });
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('www-authenticate'), status === 401 ? 'Bearer' : null);
  }
  assert.equal(toResponse({ ok: true, userId: LEAD, role: 'super_admin', sessionId: SESSION }), null);
});
test('across a mixed set of requests, every denial body is one of the five contract codes', async () => {
  const good = await mint();
  const attempts: [string | null, Partial<GuardConfig>][] = [
    [null, {}], ['Bearer abc', {}], [`Bearer ${await mint({ sub: USER })}`, {}], [`Bearer ${await mint({ sub: NOBODY })}`, {}],
    [`Bearer ${await mint({ iss: 'x' })}`, {}], [`Bearer ${await mint({ extra: { session_id: NIL } })}`, {}],
    [`Bearer ${good}`, { env: { SUPABASE_SERVICE_ROLE_KEY: '' } }], [`Bearer ${good}`, { publishableKey: 'nope' }],
    [`Bearer ${good}`, { fetch: (async () => { throw new TypeError('x'); }) as typeof fetch }],
  ];
  for (const [authorization, over] of attempts) {
    const { r } = await call(authorization, over);
    const res = toResponse(r)!;
    const { error } = (await res.json()) as { error: string };
    assert.ok((CODES as string[]).includes(error), error);
  }
});
test('remoteJwks builds a resolver for the project JWKS URL without fetching', () => {
  assert.equal(typeof remoteJwks(URL_), 'function');
});

// ---------- why the guard checks iss/aud itself: facts about supabase-js getClaims() (v2.120.0) ----------
test('FACT: getClaims() verifies signature and exp but accepts a wrong iss and aud', async () => {
  const m = mockSupabase();
  const sb = createClient(URL_, PUBLISHABLE, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: m.fn } });
  const t = await mint({ iss: 'https://evil.example/auth/v1', aud: 'some-other-app' });
  const { data, error } = await sb.auth.getClaims(t, { jwks: supabaseJwks() });
  assert.equal(error, null);
  assert.equal(data?.claims.iss, 'https://evil.example/auth/v1');
  assert.equal(m.calls.length, 0); // verified locally, no network
});
test('FACT: getClaims() sends an HS256 token to the Auth server (GET /auth/v1/user) instead of rejecting it locally', async () => {
  const m = mockSupabase();
  const sb = createClient(URL_, PUBLISHABLE, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: m.fn } });
  const t = await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' }).setSubject(LEAD).setExpirationTime('1h')
    .sign(new TextEncoder().encode('y'.repeat(40)));
  const { data, error } = await sb.auth.getClaims(t, { jwks: supabaseJwks() });
  assert.equal(data, null);
  assert.ok(error);
  assert.deepEqual(m.calls.map((c) => new globalThis.URL(c.url).pathname), ['/auth/v1/user']);
});
