// AUTH-RLS-01..15 (docs/05-testing-and-accessibility.md section 1.4): public.profiles, its sign-up trigger and Row Level Security, run in PGlite
// (Postgres compiled to WASM, no network) against the REAL migration files in supabase/migrations/, never a copy. A small shim stands in for
// what a hosted project already has (auth.users, the anon/authenticated roles, auth.uid(), Supabase's default privileges).
// What this cannot prove: Supabase's real default privileges and Data API exposure. That is AUTH-RLS-16, by hand, once, on the real project
// (read-only catalog queries, doc 05 section 1.7 check 6).
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..", "..");
const MIGRATIONS = join(ROOT, "supabase", "migrations");
const here = (f: string) => readFileSync(join(import.meta.dirname, f), "utf8");
const migrations = () => readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort().map((f) => readFileSync(join(MIGRATIONS, f), "utf8"));

async function freshDb(extraSql?: string): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(here("supabase-shim.sql"));
  for (const m of migrations()) await db.exec(m);
  if (extraSql) await db.exec(extraSql);
  return db;
}

type Role = "anon" | "authenticated";
/** Run fn the way the Data API would: role switched, verified JWT payload in request.jwt.claims, always rolled back. */
async function as<T>(db: PGlite, role: Role, claims: Record<string, unknown> | null, fn: () => Promise<T>): Promise<T> {
  await db.exec("begin");
  try {
    await db.query("select set_config('request.jwt.claims', $1, true)", [claims ? JSON.stringify(claims) : ""]);
    await db.exec(`set local role ${role}`);
    return await fn();
  } finally {
    await db.exec("rollback");
  }
}
const jwt = (sub: string, extra: Record<string, unknown> = {}) => ({ sub, role: "authenticated", aud: "authenticated", ...extra });
const denied = { code: "42501" }; // insufficient_privilege
const newUser = async (db: PGlite, email: string, userMeta: object = {}, appMeta: object = {}): Promise<string> =>
  (await db.query<{ id: string }>("insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values ($1, $2, $3) returning id", [email, JSON.stringify(userMeta), JSON.stringify(appMeta)])).rows[0]!.id;
const roleOf = async (db: PGlite, id: string) => (await db.query<{ role: string }>("select role from public.profiles where id = $1", [id])).rows[0]?.role;

describe("public.profiles on the real migration (AUTH-RLS)", () => {
  let db: PGlite;
  beforeAll(async () => { db = await freshDb(); });
  afterAll(async () => { await db.close(); });

  it("the migration files exist and are the ones under test", () => {
    expect(migrations().length).toBeGreaterThanOrEqual(1);
    expect(migrations().join("\n")).toContain("create table if not exists public.profiles");
  });

  it("AUTH-RLS-01: a new auth user gets a profile with role user", async () => {
    expect(await roleOf(db, await newUser(db, "plain@example.test"))).toBe("user");
  });

  it("AUTH-RLS-02: a role in raw_user_meta_data or raw_app_meta_data is ignored", async () => {
    const id = await newUser(db, "sneaky@example.test", { role: "super_admin" }, { role: "super_admin", roles: ["super_admin"] });
    expect(await roleOf(db, id)).toBe("user");
  });

  it("AUTH-RLS-03: user A sees only their own row, also when asking for B by id", async () => {
    const a = await newUser(db, "a@example.test"), b = await newUser(db, "b@example.test");
    const own = await as(db, "authenticated", jwt(a), () => db.query<{ id: string }>("select id from public.profiles"));
    expect(own.rows.map((r) => r.id)).toEqual([a]);
    expect((await as(db, "authenticated", jwt(a), () => db.query("select id from public.profiles where id = $1", [b]))).rows).toEqual([]);
  });

  it("AUTH-RLS-04: a token carrying a forged user_metadata.role or app_metadata.role gets no extra rows", async () => {
    const a = await newUser(db, "claim@example.test");
    await newUser(db, "victim@example.test");
    const r = await as(db, "authenticated", jwt(a, { user_metadata: { role: "super_admin" }, app_metadata: { role: "super_admin" } }), () => db.query("select id from public.profiles"));
    expect(r.rows).toHaveLength(1);
  });

  it("AUTH-RLS-05: an authenticated token with no sub sees nothing", async () => {
    await newUser(db, "nosub@example.test");
    expect((await as(db, "authenticated", { role: "authenticated", aud: "authenticated" }, () => db.query("select id from public.profiles"))).rows).toEqual([]);
  });

  it("AUTH-RLS-06: anon cannot read (42501)", async () => {
    await expect(as(db, "anon", null, () => db.query("select * from public.profiles"))).rejects.toMatchObject(denied);
  });

  it("AUTH-RLS-07: the owner cannot update their own role, nor every row at once; the role is unchanged", async () => {
    const a = await newUser(db, "promote@example.test");
    await expect(as(db, "authenticated", jwt(a), () => db.query("update public.profiles set role = 'super_admin' where id = $1", [a]))).rejects.toMatchObject(denied);
    await expect(as(db, "authenticated", jwt(a), () => db.query("update public.profiles set role = 'super_admin'"))).rejects.toMatchObject(denied);
    expect(await roleOf(db, a)).toBe("user");
  });

  it("AUTH-RLS-08: insert (even with role super_admin), delete and truncate are denied for authenticated and for anon", async () => {
    const a = await newUser(db, "writer@example.test");
    const stranger = "00000000-0000-0000-0000-000000000009";
    for (const [role, claims] of [["authenticated", jwt(a)], ["anon", null]] as const) {
      await expect(as(db, role, claims, () => db.query("insert into public.profiles (id, role) values ($1, 'super_admin')", [stranger]))).rejects.toMatchObject(denied);
      await expect(as(db, role, claims, () => db.query("delete from public.profiles where id = $1", [a]))).rejects.toMatchObject(denied);
      await expect(as(db, role, claims, () => db.query("truncate public.profiles"))).rejects.toMatchObject(denied);
    }
    expect(await roleOf(db, a)).toBe("user");
  });

  it("AUTH-RLS-09: the trigger function is not callable by clients (execute revoked)", async () => {
    const a = await newUser(db, "rpc@example.test");
    await expect(as(db, "authenticated", jwt(a), () => db.query("select public.handle_new_user()"))).rejects.toMatchObject(denied);
    await expect(as(db, "anon", null, () => db.query("select public.handle_new_user()"))).rejects.toMatchObject(denied);
  });

  it("AUTH-RLS-10: the trigger function is security definer with an empty search_path (and a sign-up insert still works)", async () => {
    const r = await db.query<{ prosecdef: boolean; proconfig: string[] | null }>("select prosecdef, proconfig from pg_proc where proname = 'handle_new_user'");
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]!.prosecdef).toBe(true);
    expect(r.rows[0]!.proconfig).toContain('search_path=""');
    expect(await roleOf(db, await newUser(db, "signup-works@example.test"))).toBe("user");
  });

  it("AUTH-RLS-11: RLS is on for every table in public, and the only policy is one SELECT policy for authenticated", async () => {
    const noRls = await db.query<{ relname: string }>(
      "select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity");
    expect(noRls.rows).toEqual([]);
    const policies = await db.query<{ cmd: string; roles: string[]; qual: string }>("select cmd, roles, qual from pg_policies where schemaname = 'public'");
    expect(policies.rows).toHaveLength(1);
    expect(policies.rows[0]).toMatchObject({ cmd: "SELECT", roles: ["authenticated"] });
    expect(policies.rows[0]!.qual).toMatch(/auth\.uid\(\)/);
  });

  it("AUTH-RLS-12: the role check accepts only user and super_admin", async () => {
    const a = await newUser(db, "check@example.test");
    await expect(db.query("update public.profiles set role = 'admin' where id = $1", [a])).rejects.toMatchObject({ code: "23514" });
    await expect(db.query("update public.profiles set role = null where id = $1", [a])).rejects.toMatchObject({ code: "23502" });
  });

  it("AUTH-RLS-13: deleting the auth user deletes the profile", async () => {
    const a = await newUser(db, "gone@example.test");
    expect(await roleOf(db, a)).toBe("user");
    await db.query("delete from auth.users where id = $1", [a]);
    expect(await roleOf(db, a)).toBeUndefined();
  });

  it("AUTH-RLS-14: the lead's one-time promotion (the migration owner, as in the SQL editor) works, and the promoted user then reads super_admin", async () => {
    const lead = await newUser(db, "lead@example.test");
    await db.query("update public.profiles set role = 'super_admin' where id = $1", [lead]);
    expect((await as(db, "authenticated", jwt(lead), () => db.query<{ role: string }>("select role from public.profiles"))).rows).toEqual([{ role: "super_admin" }]);
  });

  it("no client role holds any privilege on profiles beyond SELECT for authenticated", async () => {
    const r = await db.query<{ grantee: string; privilege_type: string }>(
      "select grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name = 'profiles' and grantee in ('anon','authenticated','service_role','public') order by 1, 2");
    expect(r.rows).toEqual([{ grantee: "authenticated", privilege_type: "SELECT" }]);
  });

  it("the migration is idempotent: running it again changes nothing and still passes its own self-check", async () => {
    const lead = await newUser(db, "rerun@example.test");
    await db.query("update public.profiles set role = 'super_admin' where id = $1", [lead]);
    for (const m of migrations()) await db.exec(m);
    expect(await roleOf(db, lead)).toBe("super_admin"); // the backfill never changes an existing role
    expect((await db.query("select 1 from pg_policies where schemaname = 'public'")).rows).toHaveLength(1);
  });
});

describe("AUTH-RLS-15: the suite bites (a deliberately broken policy must be caught)", () => {
  it("with Supabase's 'update own profile' example loaded, the owner CAN promote themselves and a second policy exists: the AUTH-RLS-07 and -11 assertions would fail", async () => {
    const bad = await freshDb(here("broken-policy.sql"));
    try {
      const a = await newUser(bad, "victim@example.test");
      // as() rolls back, so read the role inside the same transaction.
      const seen = await as(bad, "authenticated", jwt(a), async () => {
        await bad.query("update public.profiles set role = 'super_admin' where id = $1", [a]);
        return roleOf(bad, a);
      });
      expect(seen).toBe("super_admin"); // what AUTH-RLS-07 forbids
      expect((await bad.query("select 1 from pg_policies where schemaname = 'public'")).rows.length).toBe(2); // what AUTH-RLS-11 forbids
    } finally {
      await bad.close();
    }
  });
});
