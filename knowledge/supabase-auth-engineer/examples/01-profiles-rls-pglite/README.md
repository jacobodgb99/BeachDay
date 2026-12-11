# Example 1: profiles, the sign-up trigger and RLS, tested in PGlite

What good looks like (sources in `../../docs/profiles-rls-and-roles.md`):
- A `public.profiles` table linked to `auth.users` (`on delete cascade`) with `role` defaulting to `'user'` and a check that allows only `user` and `super_admin`.
- RLS on, **grants revoked first and then given back as SELECT only**, and a single SELECT policy on the caller's own row written as `(select auth.uid()) = id`.
- A `security definer` trigger with `set search_path = ''` that inserts the row with a constant role and never reads `raw_user_meta_data` or `raw_app_meta_data`. Execute is revoked from every client role.
- No UPDATE, INSERT or DELETE path for clients at all. The lead promotes their own account once as `postgres` in the SQL editor.

## Files
- `supabase-shim.sql`: stand-ins for what a hosted project already has (`anon`, `authenticated` and `service_role` roles, a cut-down `auth.users`, `auth.uid()`, `auth.jwt()`, and the "every privilege granted by default" behaviour of existing projects). **A simulation** of Supabase, simplified from its documented behaviour; check against a real project in the build phase.
- `profiles.sql`: the candidate migration.
- `rls.test.ts`: 15 tests. Each runs as a Data API request would: role switched with `set local role`, the JWT payload placed in `request.jwt.claims`, always rolled back.
- `broken-policy.sql`: the "Users can update their own profile" policy and grant from Supabase's User Management page, applied to a table that has a `role` column. It lets a user promote themselves.

## Run
From this folder (needs `@electric-sql/pglite` in `knowledge/node_modules`):
```bash
node --test rls.test.ts
```
```bash
EXTRA_SQL=broken-policy.sql node --test rls.test.ts   # must FAIL
```
Results when written (2026-12-11, Node 22.23, PGlite 0.6.3):
- Real migration: `tests 15, pass 15, fail 0` (about 1.5 s).
- With `broken-policy.sql`: `pass 12, fail 3`, exit 1. The three failures are "UPDATE of role is denied for the owner of the row", "... for every row at once" and "the only policy is one SELECT policy".
- Mutations tried on a scratch copy of `profiles.sql`, each caught by at least one test: dropping the `revoke all`, dropping `set search_path = ''`, dropping the `revoke execute`, reading `raw_user_meta_data->>'role'` in the trigger, and removing `enable row level security`.

## What the tests prove
1. The trigger creates the profile with role `user`; a `role` in `user_metadata` or `app_metadata` is ignored.
2. A user reads their own row and no one else's (the table holds several rows); a forged `user_metadata`/`app_metadata` role claim adds nothing; an authenticated token with no `sub` sees nothing; `anon` is denied (`42501`).
3. UPDATE of `role` is denied (`42501`), for one row and for all rows; INSERT, DELETE and TRUNCATE are denied.
4. The trigger function is not callable through the Data API, is `security definer`, and has `search_path=""`.
5. Every table in `public` has RLS enabled and `profiles` has exactly one policy, a SELECT.
6. The lead's promotion works as `postgres`; a `check` rejects any other role value; deleting the auth user deletes the profile.

## Not covered (to verify in the build phase against a real project)
- The real `auth.uid()`, the real default grants, and how the hosted Auth server inserts into `auth.users` (as `supabase_auth_admin`).
- Behaviour through PostgREST (the request headers, `Accept` and `Prefer` handling).
