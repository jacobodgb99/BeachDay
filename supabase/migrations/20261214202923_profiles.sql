-- =============================================================================================================
-- public.profiles: the Beach Day role table, its sign-up trigger, grants and Row Level Security.
--
-- STATUS: implements the ACCEPTED design in D-007 ("Supabase Auth replaces the console password gate",
-- docs/decisions.md), accepted by the project lead on 2026-12-14.
-- Design: docs/architecture/auth.md §4 and §14, docs/plan/supabase-auth-plan.md §3 item 4,
-- threats TH-05/TH-06 in docs/security/threat-model.md, tests AUTH-RLS-01..16 in docs/05-testing-and-accessibility.md §1.4.
-- Tested shape: knowledge/supabase-auth-engineer/examples/01-profiles-rls-pglite (PGlite simulation).
--
-- File name: Supabase CLI convention supabase/migrations/<timestamp>_<name>.sql, 14-digit UTC timestamp
-- (https://supabase.com/docs/reference/cli/supabase-migration-new,
--  https://supabase.com/docs/guides/local-development/overview, example "20250101000000_create_employees_table.sql").
--
-- Keys: this migration uses no secret key and no service_role key, and nothing in Beach Day ever may. Those keys
-- bypass RLS (https://supabase.com/docs/guides/api/api-keys). Run it with `supabase db push` or the SQL editor.
--
-- Idempotent: safe to run again. It ends with a check block that aborts if the result is not exactly this design,
-- for example if a "profiles" table from a Supabase starter template already existed with an "update own profile"
-- policy (create table if not exists would otherwise skip it silently).
-- =============================================================================================================


-- 1. The table ------------------------------------------------------------------------------------------------
-- One row per auth user, deleted with the user (on delete cascade). The role is ours, NOT the JWT "role" claim
-- (that claim is the Postgres role, "authenticated"). Only two values exist. No created_at/updated_at: the design
-- (plan §3 item 4) has none, and no client can update a row, so there is nothing to time-stamp.
create table if not exists public.profiles (
  id   uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'user' check (role in ('user', 'super_admin'))
);


-- 2. Grants first -----------------------------------------------------------------------------------------------
-- "On existing projects, a new table in public starts with every privilege already granted to all three roles"
-- (select, insert, update, delete, truncate, references, trigger, maintain on PG 17), and "Adding policies doesn't
-- take those grants back" (https://supabase.com/docs/guides/database/postgres/row-level-security,
-- https://supabase.com/docs/guides/api/securing-your-api). TRUNCATE and REFERENCES "are not subject to row security"
-- (https://www.postgresql.org/docs/current/ddl-rowsecurity.html), so only the grant stops them.
-- Revoke from every client role (service_role too: it must never exist, and if it did it should not hold grants),
-- then give back SELECT to signed-in users only. anon gets nothing.
revoke all on table public.profiles from public, anon, authenticated, service_role;
grant select on table public.profiles to authenticated;
-- Deliberately NO insert, update or delete grant for any client role. Never add Supabase's "Users can update their own
-- profile" policy + grant (https://supabase.com/docs/guides/auth/managing-user-data): its using/with check compare
-- only the id, so every user could run  update public.profiles set role = 'super_admin'  on their own row.
-- If users ever edit a display name, it goes in a separate table, never in the one holding the role.


-- 3. Row Level Security -----------------------------------------------------------------------------------------
-- "Enable RLS on every table and view exposed through the Data API" (RLS guide above).
alter table public.profiles enable row level security;
-- NOT "force row level security", on purpose. FORCE only adds the table OWNER to the policies; anon and authenticated
-- are already subject to them. The owner here is the migration role (postgres), which runs the security definer
-- trigger below and the lead's one-time promotion in the SQL editor. With FORCE and no insert/update policy (there
-- must be none), both would fail unless postgres has BYPASSRLS ("Table owners normally bypass row security",
-- PostgreSQL docs above; whether hosted postgres has BYPASSRLS is to verify), and a failing trigger blocks every
-- sign-up. Adding owner-only policies to make FORCE work would add write paths for no gain against clients.

-- The only policy: a signed-in user reads their own row. (select auth.uid()) is evaluated once per statement
-- (initPlan) and is the documented pattern; auth.uid() is null for anon and for tokens without sub, so they see
-- nothing. Never add an "or auth.uid() is null" branch (RLS guide, Danger box).
drop policy if exists "profiles: read own row" on public.profiles;
create policy "profiles: read own row"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);


-- 4. The sign-up trigger ----------------------------------------------------------------------------------------
-- Creates the profile when Supabase Auth inserts into auth.users (email, password or Google sign-up alike).
-- It inserts the id ONLY, so role always takes the column default 'user'. It never reads raw_user_meta_data
-- ("Users can edit their own user metadata", https://supabase.com/docs/guides/auth/managing-user-data) or
-- raw_app_meta_data. security definer: runs as the function owner, so it can insert although no client may.
-- set search_path = '' with schema-qualified names: "Without a pinned search_path, a caller can point an unqualified
-- name at their own object and run it with the function owner's privileges" (RLS guide). With the empty path an
-- unqualified name would fail every sign-up ("Database error saving new user"), so every name is qualified.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

-- "New functions are callable by every role. Postgres grants execute to PUBLIC through a global default", and a
-- function in public is reachable over the Data API (rpc). A trigger does not need the caller to hold execute.
revoke execute on function public.handle_new_user() from public, anon, authenticated, service_role;

-- drop + create keeps re-runs idempotent and replaces a starter-template trigger of the same name (which reads metadata).
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- 5. Backfill ---------------------------------------------------------------------------------------------------
-- Accounts created before this migration (for example the lead's own test sign-up) get a profile too, as 'user'.
-- Runs as the migration owner; adds rows only, never changes an existing role.
insert into public.profiles (id)
select u.id from auth.users u
on conflict (id) do nothing;


-- 6. Self-check: abort the migration unless the result is exactly the design -------------------------------------
-- create table if not exists skips a pre-existing table, so every property this design relies on is asserted here,
-- on the live database (the PGlite harness never runs there). Ward's review F-13:
-- docs/security/reviews/2026-12-11-supabase-auth-design.md §6.
do $check$
declare
  t   constant regclass := 'public.profiles'::regclass;
  fn  constant regprocedure := 'public.handle_new_user()'::regprocedure;
  r   text;
  p   text;
  privs text[] := array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
begin
  -- Row Level Security on.
  if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = t) then
    raise exception 'profiles: row level security is not enabled';
  end if;

  -- Exactly one policy: SELECT for authenticated.
  if (select count(*) from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'profiles') <> 1
     or not exists (select 1 from pg_catalog.pg_policies
                    where schemaname = 'public' and tablename = 'profiles' and policyname = 'profiles: read own row'
                      and cmd = 'SELECT' and roles = '{authenticated}') then
    raise exception 'profiles: expected exactly one policy, the SELECT "profiles: read own row" for authenticated';
  end if;

  -- Exactly two columns: id uuid, role text not null default 'user'.
  if (select array_agg(a.attname::text order by a.attname) from pg_catalog.pg_attribute a
      where a.attrelid = t and a.attnum > 0 and not a.attisdropped) <> array['id', 'role'] then
    raise exception 'profiles: unexpected columns (a pre-existing table?); expected exactly id, role';
  end if;
  if (select pg_catalog.format_type(a.atttypid, a.atttypmod) from pg_catalog.pg_attribute a
      where a.attrelid = t and a.attname = 'id') <> 'uuid' then
    raise exception 'profiles: id must be uuid';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute a
                 where a.attrelid = t and a.attname = 'role' and a.attnotnull
                   and pg_catalog.format_type(a.atttypid, a.atttypmod) = 'text') then
    raise exception 'profiles: role must be text not null';
  end if;
  if (select pg_catalog.pg_get_expr(d.adbin, d.adrelid) from pg_catalog.pg_attrdef d
      join pg_catalog.pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
      where d.adrelid = t and a.attname = 'role') is distinct from '''user''::text' then
    raise exception 'profiles: the role default must be exactly ''user''';
  end if;

  -- Exactly one check constraint, allowing only user and super_admin (exact text, not a LIKE).
  if (select array_agg(pg_catalog.pg_get_constraintdef(c.oid)) from pg_catalog.pg_constraint c
      where c.conrelid = t and c.contype = 'c')
     is distinct from array['CHECK ((role = ANY (ARRAY[''user''::text, ''super_admin''::text])))'] then
    raise exception 'profiles: the role check must be exactly role in (user, super_admin)';
  end if;

  -- id is the primary key, and a foreign key to auth.users(id) with on delete cascade.
  if not exists (select 1 from pg_catalog.pg_constraint c
                 where c.conrelid = t and c.contype = 'p'
                   and c.conkey = array[(select attnum from pg_catalog.pg_attribute where attrelid = t and attname = 'id')]) then
    raise exception 'profiles: id must be the primary key';
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint c
                 where c.conrelid = t and c.contype = 'f'
                   and c.confrelid = 'auth.users'::regclass and c.confdeltype = 'c'
                   and c.conkey = array[(select attnum from pg_catalog.pg_attribute where attrelid = t and attname = 'id')]
                   and c.confkey = array[(select attnum from pg_catalog.pg_attribute
                                          where attrelid = 'auth.users'::regclass and attname = 'id')]) then
    raise exception 'profiles: id must reference auth.users(id) on delete cascade';
  end if;

  -- The trigger function: security definer, search_path pinned empty, owned by the table owner (otherwise its insert
  -- is subject to RLS, there is no insert policy, and every sign-up fails).
  if not exists (select 1 from pg_catalog.pg_proc f
                 where f.oid = fn and f.prosecdef and f.proconfig = array['search_path=""']
                   and f.proowner = (select relowner from pg_catalog.pg_class where oid = t)) then
    raise exception 'profiles: handle_new_user must be security definer, search_path empty, owned by the table owner';
  end if;

  -- The trigger: on auth.users, AFTER INSERT FOR EACH ROW, enabled, calling public.handle_new_user().
  -- tgtype bits: 1 = ROW, 2 = BEFORE, 4 = INSERT.
  if not exists (select 1 from pg_catalog.pg_trigger g
                 where g.tgrelid = 'auth.users'::regclass and g.tgname = 'on_auth_user_created'
                   and g.tgfoid = fn and not g.tgisinternal and g.tgenabled <> 'D'
                   and (g.tgtype & 1) = 1 and (g.tgtype & 2) = 0 and (g.tgtype & 4) = 4) then
    raise exception 'profiles: trigger on_auth_user_created (after insert for each row on auth.users) is missing or wrong';
  end if;

  -- No other trigger may touch the role (Ward's review F-14). A starter-template trigger on auth.users that copies
  -- raw_user_meta_data into profiles, or a BEFORE INSERT/UPDATE trigger or a rewrite rule on profiles, could set
  -- role = 'super_admin' for any sign-up, and none of the checks above would see it.
  if exists (select 1 from pg_catalog.pg_trigger g
             where g.tgrelid = 'auth.users'::regclass and not g.tgisinternal and g.tgname <> 'on_auth_user_created') then
    raise exception 'profiles: auth.users has triggers other than on_auth_user_created (%). Inspect them with: select tgname, tgfoid::regprocedure from pg_trigger where tgrelid = ''auth.users''::regclass and not tgisinternal; and drop any that writes public.profiles',
      (select string_agg(g.tgname::text, ', ' order by g.tgname) from pg_catalog.pg_trigger g
       where g.tgrelid = 'auth.users'::regclass and not g.tgisinternal and g.tgname <> 'on_auth_user_created');
  end if;
  if exists (select 1 from pg_catalog.pg_trigger g where g.tgrelid = t and not g.tgisinternal) then
    raise exception 'profiles: public.profiles must have no triggers (found: %). Inspect them with: select tgname, tgfoid::regprocedure from pg_trigger where tgrelid = ''public.profiles''::regclass and not tgisinternal',
      (select string_agg(g.tgname::text, ', ' order by g.tgname) from pg_catalog.pg_trigger g where g.tgrelid = t and not g.tgisinternal);
  end if;
  if exists (select 1 from pg_catalog.pg_rules where schemaname = 'public' and tablename = 'profiles') then
    raise exception 'profiles: public.profiles must have no rewrite rules (found: %). Inspect them with: select rulename, definition from pg_rules where schemaname = ''public'' and tablename = ''profiles''',
      (select string_agg(rulename::text, ', ' order by rulename) from pg_catalog.pg_rules where schemaname = 'public' and tablename = 'profiles');
  end if;

  -- Grants: no write-type privilege and no execute for client roles; anon cannot even select.
  if current_setting('server_version_num')::int >= 170000 then
    privs := pg_catalog.array_append(privs, 'MAINTAIN');  -- MAINTAIN exists from PostgreSQL 17
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    foreach p in array privs loop
      if pg_catalog.has_table_privilege(r, t, p) then
        raise exception 'profiles: % must not have %', r, p;
      end if;
    end loop;
    if pg_catalog.has_function_privilege(r, fn, 'EXECUTE') then
      raise exception 'profiles: % must not be able to execute public.handle_new_user()', r;
    end if;
  end loop;
  if pg_catalog.has_table_privilege('anon', t, 'SELECT') then
    raise exception 'profiles: anon must not have SELECT';
  end if;
end
$check$;


-- 7. Promotion: ONLY the project lead, ONCE, by hand. NOT executed by this migration. ------------------------------
-- No code path, Function, agent, migration or console proposal ever sets a role. After signing up and confirming,
-- the lead finds their user id in Authentication > Users and runs this in the Supabase dashboard SQL editor
-- (it runs as the table owner, which bypasses RLS). Protect the Supabase account with MFA: whoever opens the SQL
-- editor can promote any account (https://supabase.com/docs/guides/security/production-checklist).
--
--   update public.profiles set role = 'super_admin' where id = '<your auth.users uuid>';
--   select id, role from public.profiles where role = 'super_admin';   -- expect exactly one row: yours
