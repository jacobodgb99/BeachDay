-- Copied from knowledge/supabase-auth-engineer/examples/01-profiles-rls-pglite (Juno) and owned here by Tess; re-copy when the example changes.
-- DELIBERATELY BROKEN. Loaded on top of the real migration by AUTH-RLS-15 in tests/db/rls.test.ts.
-- It is the "Each user can update their own profile" example from
-- https://supabase.com/docs/guides/auth/managing-user-data applied to a table that has a role column.
-- Policy and grant together let a user run: update public.profiles set role = 'super_admin' where id = auth.uid().
-- The suite must fail with this file loaded.
grant update on table public.profiles to authenticated;

create policy "Users can update their own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);
