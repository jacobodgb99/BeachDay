-- DELIBERATELY BROKEN. Loaded on top of profiles.sql by "EXTRA_SQL=broken-policy.sql node --test rls.test.ts".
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
