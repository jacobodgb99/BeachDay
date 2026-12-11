// Run: node --test rls.test.ts            (the real migration: must pass)
//      EXTRA_SQL=broken-policy.sql node --test rls.test.ts   (must FAIL: proves the suite bites)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const here = (f: string) => new URL(f, import.meta.url);
const sql = (f: string) => readFileSync(here(f), 'utf8');

let db: PGlite;

before(async () => {
  db = new PGlite();
  await db.exec(sql('supabase-shim.sql'));
  await db.exec(sql('profiles.sql'));
  if (process.env.EXTRA_SQL) await db.exec(sql(process.env.EXTRA_SQL));
});
after(async () => { await db.close(); });

type Role = 'anon' | 'authenticated';

/** Run fn as a Data API request would: role switched, verified JWT payload in request.jwt.claims. Always rolled back. */
async function as<T>(role: Role, claims: Record<string, unknown> | null, fn: () => Promise<T>): Promise<T> {
  await db.exec('begin');
  try {
    await db.query("select set_config('request.jwt.claims', $1, true)", [claims ? JSON.stringify(claims) : '']);
    await db.exec(`set local role ${role}`);
    return await fn();
  } finally {
    await db.exec('rollback');
  }
}
const jwt = (sub: string, extra: Record<string, unknown> = {}) => ({ sub, role: 'authenticated', aud: 'authenticated', ...extra });
const deniedWith = (code: string) => (e: unknown) => (e as { code?: string }).code === code;

async function newUser(email: string, userMeta: object = {}, appMeta: object = {}): Promise<string> {
  const r = await db.query<{ id: string }>(
    'insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values ($1, $2, $3) returning id',
    [email, JSON.stringify(userMeta), JSON.stringify(appMeta)],
  );
  return r.rows[0].id;
}
const roleOf = async (id: string) =>
  (await db.query<{ role: string }>('select role from public.profiles where id = $1', [id])).rows[0]?.role;

test('trigger creates the profile with role user', async () => {
  const id = await newUser('plain@example.test');
  assert.equal(await roleOf(id), 'user');
});

test('role in user_metadata or app_metadata is ignored', async () => {
  const id = await newUser('sneaky@example.test', { role: 'super_admin' }, { role: 'super_admin' });
  assert.equal(await roleOf(id), 'user');
});

test('a user reads their own row and no other', async () => {
  const a = await newUser('a@example.test');
  const b = await newUser('b@example.test');
  const own = await as('authenticated', jwt(a), () => db.query<{ id: string }>('select id from public.profiles'));
  assert.deepEqual(own.rows.map((r) => r.id), [a]); // table holds several rows; only the caller's is visible
  const other = await as('authenticated', jwt(a), () =>
    db.query('select id from public.profiles where id = $1', [b]));
  assert.equal(other.rows.length, 0);
});

test('a forged role claim in user_metadata gives no extra rows', async () => {
  const a = await newUser('claim@example.test');
  await newUser('victim@example.test');
  const r = await as('authenticated', jwt(a, { user_metadata: { role: 'super_admin' }, app_metadata: { role: 'super_admin' } }),
    () => db.query('select id from public.profiles'));
  assert.equal(r.rows.length, 1);
});

test('an authenticated token without sub sees nothing (auth.uid() is null)', async () => {
  await newUser('nosub@example.test');
  const r = await as('authenticated', { role: 'authenticated', aud: 'authenticated' }, () => db.query('select id from public.profiles'));
  assert.equal(r.rows.length, 0);
});

test('anon cannot read (no grant: 42501)', async () => {
  await assert.rejects(as('anon', null, () => db.query('select * from public.profiles')), deniedWith('42501'));
});

test('UPDATE of role is denied for the owner of the row (grant revoked, no policy)', async () => {
  const a = await newUser('promote@example.test');
  await assert.rejects(
    as('authenticated', jwt(a), () => db.query("update public.profiles set role = 'super_admin' where id = $1", [a])),
    deniedWith('42501'),
  );
  assert.equal(await roleOf(a), 'user');
});

test('UPDATE of role is denied even for every row at once', async () => {
  const a = await newUser('bulk@example.test');
  await assert.rejects(
    as('authenticated', jwt(a), () => db.query("update public.profiles set role = 'super_admin'")),
    deniedWith('42501'),
  );
});

test('INSERT, DELETE and TRUNCATE are denied', async () => {
  const a = await newUser('writer@example.test');
  const stranger = '00000000-0000-0000-0000-000000000009';
  await assert.rejects(as('authenticated', jwt(a), () =>
    db.query("insert into public.profiles (id, role) values ($1, 'super_admin')", [stranger])), deniedWith('42501'));
  await assert.rejects(as('authenticated', jwt(a), () =>
    db.query('delete from public.profiles where id = $1', [a])), deniedWith('42501'));
  await assert.rejects(as('authenticated', jwt(a), () => db.query('truncate public.profiles')), deniedWith('42501'));
  assert.equal(await roleOf(a), 'user');
});

test('the trigger function is not callable by clients (execute revoked)', async () => {
  const a = await newUser('rpc@example.test');
  await assert.rejects(as('authenticated', jwt(a), () => db.query('select public.handle_new_user()')), deniedWith('42501'));
  await assert.rejects(as('anon', null, () => db.query('select public.handle_new_user()')), deniedWith('42501'));
});

test('the trigger function is security definer with an empty search_path', async () => {
  const r = await db.query<{ prosecdef: boolean; proconfig: string[] | null }>(
    "select prosecdef, proconfig from pg_proc where proname = 'handle_new_user'");
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].prosecdef, true);
  assert.ok(r.rows[0].proconfig?.includes('search_path=""'), `proconfig was ${JSON.stringify(r.rows[0].proconfig)}`);
});

test('RLS is enabled on every table in public, and the only policy is one SELECT policy', async () => {
  const t = await db.query<{ relname: string }>(
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
  assert.deepEqual(t.rows, []);
  const p = await db.query<{ cmd: string; roles: string[] }>(
    "select cmd, roles from pg_policies where schemaname = 'public' and tablename = 'profiles'");
  assert.equal(p.rows.length, 1);
  assert.equal(p.rows[0].cmd, 'SELECT');
});

test('the lead can promote an account from the SQL editor (role postgres), and only then', async () => {
  const lead = await newUser('lead@example.test');
  await db.query("update public.profiles set role = 'super_admin' where id = $1", [lead]);
  const seen = await as('authenticated', jwt(lead), () => db.query<{ role: string }>('select role from public.profiles'));
  assert.deepEqual(seen.rows.map((r) => r.role), ['super_admin']);
});

test('the role column only accepts user or super_admin', async () => {
  const a = await newUser('check@example.test');
  await assert.rejects(db.query("update public.profiles set role = 'admin' where id = $1", [a]), deniedWith('23514'));
});

test('deleting the auth user deletes the profile (on delete cascade)', async () => {
  const a = await newUser('gone@example.test');
  assert.equal(await roleOf(a), 'user');
  await db.query('delete from auth.users where id = $1', [a]);
  assert.equal(await roleOf(a), undefined);
});
