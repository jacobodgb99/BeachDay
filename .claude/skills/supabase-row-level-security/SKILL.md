---
description: "Design and test Row Level Security for Beach Day's public.profiles table: a trigger that always creates role 'user', a select-own-row policy, no way to change role, revokes for anon and authenticated, and tests for every verb. Use when writing or reviewing a migration, a policy, a grant or the SQL that reads or promotes a role."
---

# Supabase Row Level Security and profiles (A2)

Owner: supabase-auth-engineer. Shared by: security-expert, qa-engineer, agent-console-engineer.

Status: part of D-007 (Accepted 2026-12-14). The migration lives in `supabase/migrations/` (owner: supabase-auth-engineer, through git, reviewed by the security expert); the tested examples stay under `knowledge/supabase-auth-engineer/`.

## Rules
1. **RLS on every table** in an exposed schema, and revoke the default grants: "Adding policies doesn't remove them". Source: <https://supabase.com/docs/guides/database/postgres/row-level-security>
2. Write policies for `authenticated` (and `anon` only for data meant to be public, never `using (true)` on private data).
3. Use `(select auth.uid()) = id`, not a bare `auth.uid()` (the documented pattern; same source).
4. Never base a policy or a check on `user_metadata` or `raw_user_meta_data`. Users can edit it. Source: <https://supabase.com/docs/guides/auth/managing-user-data>
5. The `service_role` and secret keys skip every policy, so they must not exist here (`supabase-auth`).

## `public.profiles` (plan §3.4)
```sql
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  role text not null default 'user' check (role in ('user', 'super_admin'))
);
alter table public.profiles enable row level security;
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
create policy "own row" on public.profiles for select to authenticated
  using ((select auth.uid()) = id);
-- no insert, update or delete policy, and no such grants
```
- The row comes from a trigger on `auth.users` insert. The function is `security definer set search_path = ''` and every name is schema-qualified (`public.profiles`). It inserts the literal `'user'` and ignores metadata. This is the guide's pattern. With the empty `search_path`, an unqualified name fails every sign-up with "Database error saving new user". Source: <https://supabase.com/docs/guides/auth/managing-user-data>
- The client never inserts a profile: there is no insert policy, so it would fail.
- `on delete cascade` removes the profile with the user.
- The lead promotes their own account once: `update public.profiles set role = 'super_admin' where id = '<uuid>'` in the dashboard SQL editor. If users ever edit their own data, grant UPDATE on those **columns only**, never on `role`.
- Our `profiles.role` and the JWT `role` claim (`authenticated`) are different things. Name them apart in code and docs.

## Tests (every change)
- As `anon`: select returns nothing or errors, no writes.
- As user A: sees only A's row. UPDATE of `role` denied. INSERT and DELETE denied. Metadata `{"role":"super_admin"}` at sign-up still gives `'user'`.
- Deleting the auth user deletes the profile.
- A deliberately broken policy file must fail the suite (proves the tests bite). Example: `knowledge/supabase-auth-engineer/examples/` (PGlite, offline).
- Docs suggest asserting allow and deny for select, insert, update and delete for `anon` and `authenticated` (pgTAP under `supabase/tests/`). Same RLS source.
