-- Copied from knowledge/supabase-auth-engineer/examples/01-profiles-rls-pglite (Juno) and owned here by Tess; re-copy when the example changes.
-- A stand-in for the parts of a hosted Supabase project that profiles.sql depends on.
-- Real projects ship these already; this file only exists so the migration can run in PGlite.
-- Simplified from Supabase's own definitions (to verify against a real project before relying on details).

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

-- Only the columns this example needs. The real table has many more.
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_app_meta_data jsonb not null default '{}'::jsonb,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- auth.uid(): the user id (the "sub" claim) of the request. PostgREST puts the verified JWT payload in
-- the request.jwt.claims setting; it is null for anon and for tokens without a sub.
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb
$$;
grant execute on function auth.uid(), auth.jwt() to anon, authenticated, service_role;

-- "On existing projects, new objects in public receive [all privileges] ... anon, authenticated, service_role"
-- (https://supabase.com/docs/guides/api/securing-your-api#default-privileges). Simulated here so the
-- migration's explicit revokes are really tested.
alter default privileges for role postgres in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on functions to anon, authenticated, service_role;
