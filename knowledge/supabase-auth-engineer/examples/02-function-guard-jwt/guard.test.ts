// Run: node --test guard.test.ts
// No network: keys are generated locally (ES256), the Supabase Data API is a small in-memory mock.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, exportJWK, SignJWT, createLocalJWKSet, jwtVerify, type JWK, type CryptoKey } from 'jose';
import { createClient } from '@supabase/supabase-js';
import { requireSuperAdmin, forbiddenSupabaseEnv, publishableKeyProblem, remoteJwks, toResponse, type GuardConfig, type GuardResult } from './guard.ts';

const URL_ = 'https://abcdefghijklmnop.supabase.co';
const ISS = `${URL_}/auth/v1`;
const PUBLISHABLE = 'sb_publishable_EXAMPLEEXAMPLEEXAMPLE';
const LEAD = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const NOBODY = '33333333-3333-4333-8333-333333333333';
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
  new SignJWT({ role: 'authenticated', aal: 'aal1', session_id: 'a-session', ...o.extra })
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
const expectDeny = (r: GuardResult, status: number, code?: string) => {
  assert.equal(r.ok, false);
  if (!r.ok) { assert.equal(r.status, status); if (code) assert.equal(r.code, code); }
};

// ---------- 401: the token itself is not acceptable ----------
test('no Authorization header -> 401', async () => expectDeny((await call(null)).r, 401));
test('wrong scheme (Basic) -> 401', async () => expectDeny((await call('Basic dXNlcjpwYXNz')).r, 401));
test('malformed token (not three base64url parts) -> 401', async () => {
  for (const bad of ['Bearer abc', 'Bearer a.b', 'Bearer a.b.c.d', 'Bearer ', 'Bearer a b c']) expectDeny((await call(bad)).r, 401);
});
test('three parts that are not JWT JSON -> 401', async () => expectDeny((await call('Bearer aaaa.bbbb.cccc')).r, 401));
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
    expectDeny((await call(`Bearer ${await mint({ extra: { role } })}`)).r, 401, 'wrong_token_kind');
});
test('anonymous sign-in user -> 401 (is_anonymous: true)', async () =>
  expectDeny((await call(`Bearer ${await mint({ extra: { is_anonymous: true } })}`)).r, 401, 'wrong_token_kind'));
test('subject that is not a UUID -> 401', async () =>
  expectDeny((await call(`Bearer ${await mint({ sub: "1' or '1'='1" })}`)).r, 401, 'bad_subject'));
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
  expectDeny(r, 401, 'bad_header');
  assert.equal(calls.length, 0);
});
test('HS256 confusion (public key used as HMAC secret) -> 401 with no network call', async () => {
  const secret = new TextEncoder().encode(JSON.stringify(good.jwk)); // the attacker knows the public key
  const t = await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256', kid: 'signing-key-1' })
    .setIssuer(ISS).setAudience('authenticated').setSubject(LEAD).setExpirationTime('1h').sign(secret);
  const { r, calls } = await call(`Bearer ${t}`);
  expectDeny(r, 401, 'bad_header');
  assert.equal(calls.length, 0);
});
test('HS256 with no kid -> 401', async () => {
  const t = await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISS).setAudience('authenticated').setSubject(LEAD).setExpirationTime('1h').sign(new TextEncoder().encode('x'.repeat(40)));
  expectDeny((await call(`Bearer ${t}`)).r, 401, 'bad_header');
});

// ---------- 403 / 200: the token is fine, the role decides ----------
test('valid token, role user -> 403', async () =>
  expectDeny((await call(`Bearer ${await mint({ sub: USER })}`)).r, 403, 'not_super_admin'));
test('valid token, no profile row -> 403', async () =>
  expectDeny((await call(`Bearer ${await mint({ sub: NOBODY })}`)).r, 403, 'no_profile'));
test('valid token, role super_admin -> 200 with the user id', async () => {
  const { r } = await call(`Bearer ${await mint({ sub: LEAD })}`);
  assert.deepEqual(r, { ok: true, userId: LEAD, role: 'super_admin' });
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
  expectDeny((await call(`Bearer ${await mint()}`, { fetch: boom })).r, 503, 'auth_backend_unreachable');
});
test('Supabase answers 5xx or garbage -> 503', async () => {
  const t = await mint();
  expectDeny((await call(`Bearer ${t}`, { fetch: (async () => new Response('x', { status: 503 })) as typeof fetch })).r, 503);
  expectDeny((await call(`Bearer ${t}`, { fetch: (async () => new Response('<html>', { status: 200 })) as typeof fetch })).r, 503, 'auth_backend_bad_response');
});
test('Data API rejects the token (key revoked after our local check) -> 401', async () => {
  const t = await mint();
  expectDeny((await call(`Bearer ${t}`, { fetch: (async () => new Response('{}', { status: 401 })) as typeof fetch })).r, 401, 'rejected_by_data_api');
});
test('an unexpected response shape (two rows, or a non-array) -> 403', async () => {
  const t = await mint();
  for (const body of ['[{"role":"super_admin"},{"role":"user"}]', '{"role":"super_admin"}', '[{"role":["super_admin"]}]'])
    expectDeny((await call(`Bearer ${t}`, { fetch: (async () => new Response(body, { status: 200 })) as typeof fetch })).r, 403);
});

// ---------- the secret key must not exist ----------
test('SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY set -> 500 even for a valid super_admin token', async () => {
  const t = await mint({ sub: LEAD });
  for (const name of ['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_KEY'])
    expectDeny((await call(`Bearer ${t}`, { env: { [name]: 'anything' } })).r, 500, 'forbidden_supabase_key_configured');
});
test('an sb_secret_ value under any name -> 500', async () =>
  expectDeny((await call(`Bearer ${await mint()}`, { env: { MY_HELPER_KEY: 'sb_secret_EXAMPLEEXAMPLE' } })).r, 500));
test('a legacy service_role JWT under any name -> 500', async () => {
  const legacy = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: 'supabase', ref: 'abcdefghijklmnop', role: 'service_role' })}.sig`;
  expectDeny((await call(`Bearer ${await mint()}`, { env: { SOMETHING: legacy } })).r, 500);
});
test('SUPABASE_JWT_SECRET (the legacy shared HS256 secret) -> 500 even for a valid super_admin token (AUTH-ENV-01)', async () => {
  const t = await mint({ sub: LEAD });
  expectDeny((await call(`Bearer ${t}`, { env: { SUPABASE_JWT_SECRET: 'x' } })).r, 500, 'forbidden_supabase_key_configured');
  assert.deepEqual(forbiddenSupabaseEnv({ SUPABASE_JWT_SECRET: 'super-secret-value' }), ['SUPABASE_JWT_SECRET']);
});
test('the publishable key must start with sb_publishable_ (AUTH-ENV-04)', async () => {
  const t = await mint({ sub: LEAD });
  const anonJwt = `${b64({ alg: 'HS256' })}.${b64({ iss: 'supabase', role: 'anon' })}.sig`;
  for (const bad of ['', 'sb_secret_EXAMPLEEXAMPLE', 'sb_publishable_', anonJwt, 'publishable', ' sb_publishable_EXAMPLE'])
    expectDeny((await call(`Bearer ${t}`, { publishableKey: bad })).r, 500, 'publishable_key_invalid');
  // the public env var is checked too, even when the key passed in is fine
  expectDeny((await call(`Bearer ${t}`, { env: { VITE_SUPABASE_PUBLISHABLE_KEY: anonJwt } })).r, 500, 'publishable_key_invalid');
  assert.equal(publishableKeyProblem(PUBLISHABLE), null);
  assert.equal(publishableKeyProblem(undefined), 'missing');
  assert.ok(!String(publishableKeyProblem('sb_secret_SHOULD_NOT_APPEAR')).includes('SHOULD_NOT_APPEAR'));
});
test('the public pair is fine: publishable key and URL in the environment', () => {
  assert.deepEqual(forbiddenSupabaseEnv({ VITE_SUPABASE_URL: URL_, VITE_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE, NODE_ENV: 'production' }), []);
  const anonJwt = `${b64({ alg: 'HS256' })}.${b64({ iss: 'supabase', role: 'anon' })}.sig`;
  assert.deepEqual(forbiddenSupabaseEnv({ LEGACY_ANON: anonJwt }), []); // anon is public by design (legacy key)
});
test('forbiddenSupabaseEnv reports names, never values', () => {
  const out = forbiddenSupabaseEnv({ SUPABASE_SECRET_KEY: 'sb_secret_SHOULD_NOT_APPEAR' });
  assert.deepEqual(out, ['SUPABASE_SECRET_KEY']);
  assert.ok(!JSON.stringify(out).includes('SHOULD_NOT_APPEAR'));
});

// ---------- responses ----------
test('toResponse: no detail leaks, 401 carries WWW-Authenticate', async () => {
  const r401 = toResponse({ ok: false, status: 401, code: 'invalid_token' })!;
  assert.equal(r401.status, 401);
  assert.deepEqual(await r401.json(), { error: 'unauthorized' });
  assert.equal(r401.headers.get('www-authenticate'), 'Bearer');
  assert.equal(r401.headers.get('cache-control'), 'no-store');
  assert.equal(toResponse({ ok: true, userId: LEAD, role: 'super_admin' }), null);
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
