# profiles, Row Level Security and the role

Sources (fetched 2026-12-11):
- Row Level Security: <https://supabase.com/docs/guides/database/postgres/row-level-security>
- PostgreSQL, Row Security Policies: <https://www.postgresql.org/docs/current/ddl-rowsecurity.html>
- Securing your API (grants and default privileges): <https://supabase.com/docs/guides/api/securing-your-api>
- User Management (the profiles table and trigger): <https://supabase.com/docs/guides/auth/managing-user-data>
- Custom Access Token Hook: <https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook>, Auth Hooks: <https://supabase.com/docs/guides/auth/auth-hooks>, Before User Created: <https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook>
- JWTs (querying as the caller): <https://supabase.com/docs/guides/auth/jwts>
- Production security checklist: <https://supabase.com/docs/guides/security/production-checklist>
- Runnable proof: `examples/01-profiles-rls-pglite` (PGlite, simulated Supabase roles; it is a simulation, to verify against a real project in the build phase)

## The design in one paragraph
`public.profiles(id uuid pk references auth.users on delete cascade, role text not null default 'user' check (role in ('user','super_admin')))`. RLS on. Signed-in users get `SELECT` only, through one policy on their own row. Nobody but the table owner (the lead in the SQL editor) can insert, update or delete. A `security definer` trigger creates the row with a constant `'user'`. Functions read `role` with the caller's own token. The role is never put in the JWT.

## RLS basics (quotes)
- "Policies ... Think of a policy as adding a `WHERE` clause to every query."
- Two layers: "Grants decide whether a role can run an operation on the table at all. Policies decide which rows that operation applies to. Set both for every table you expose."
- "Enable RLS on every table and view exposed through the Data API." "Once RLS is enabled, no data is accessible through the API when using a publishable key, until you create policies."
- `auth.uid()`: "returns `null` for any request whose JWT has no `sub` claim. That includes every `anon` request." The Danger box: a policy with an `or auth.uid() is null` branch "returns every row to any request without a user ID". Never add that branch. Add `to authenticated`.
- Performance: wrapping the call in a select, `(select auth.uid()) = id`, "causes an `initPlan` to be run by the Postgres optimizer, which allows it to "cache" the results per-statement, rather than calling the function on each row."
- UPDATE policies: "To perform an `UPDATE` operation, a corresponding SELECT policy is required." `using` checks the existing row; `with check` "checks the resulting row".
- "A `security definer` function in an exposed schema is callable over the Data API with the creator's privileges." "Set `search_path = ''` on every `security definer` function and schema-qualify the names inside it. Without a pinned `search_path`, a caller can point an unqualified name at their own object and run it with the function owner's privileges."
- "Views bypass RLS by default because they are usually created with the `postgres` user." Beach Day has no views over `profiles`.

## Grants are where this goes wrong (quotes)
- "On existing projects, a new table in `public` starts with every privilege already granted to all three roles. The default grants include `select`, `insert`, `update`, `delete`, `truncate`, `references`, `trigger`, and, on Postgres 17, `maintain`". "Adding policies doesn't take those grants back. A table protected only by policies still hands `anon` an insert path if you never revoke the grant."
- "Supabase is changing the platform default to revoke these automatic grants so that exposure becomes opt-in." "Not every project grants these automatically." Do not rely on either behaviour: the migration revokes and re-grants explicitly.
- "Revoke any existing grants from both client roles: `revoke all on table public.reports from anon, authenticated;` Grant back only the privileges the role needs." Grants and RLS "belong in the same migration".
- PostgreSQL: "Operations that apply to the whole table, such as TRUNCATE and REFERENCES, are not subject to row security." So `truncate` is controlled by the grant alone. The example proves `truncate public.profiles` is denied only because the grant is gone. Also: "Table owners normally bypass row security", which is why the lead's SQL editor (role `postgres`) can promote an account.
- "New functions are callable by every role. Postgres grants `execute` to `PUBLIC` through a global default". So the trigger function gets `revoke execute on function public.handle_new_user() from public, anon, authenticated`. (A trigger does not need the invoking role to hold `execute`; the example proves sign-up still works.)

## The official profiles example, and the trap in it
The User Management page shows a `profiles` table, a trigger, and this policy:
```sql
create policy "Users can update their own profile"
on public.profiles for update to authenticated
using ( (select auth.uid()) = id ) with check ( (select auth.uid()) = id );
```
with `GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;`. That is right for first and last names. On a table with a `role` column it lets every user run `update public.profiles set role = 'super_admin' where id = auth.uid()`: `using` and `with check` only compare the id. `examples/01-profiles-rls-pglite/broken-policy.sql` is exactly this and the suite fails with it loaded (3 failures). If users ever need to edit their own display name, put it in a **separate table** (or use column-level `grant update (display_name)`), never in the table that holds the role.

The same page's trigger reads `new.raw_user_meta_data ->> 'first_name'`. Our trigger inserts `role` as a constant and reads no metadata at all.

## Why not user_metadata, app_metadata or the JWT
- "Users can edit their own user metadata, so a role or tenant ID stored there lets a user grant themselves access. Any signed-in user can add, overwrite, or remove fields in their `user_metadata`, and Supabase Auth doesn't check the values. ... Don't use user metadata, including the `user_metadata` claim in the JWT, in RLS policies or authorization logic."
- "Store values that users must not change in `app_metadata` ... Set it from a trusted server with your project's secret key, for example with `auth.admin.updateUserById()`." Beach Day uses no secret key, so `app_metadata` is out; the lead's SQL editor could edit it but that adds a second source of truth.
- `auth.jwt()`: "Keep in mind that a JWT is not always up-to-date ... even if you remove a user from a team and update the `app_metadata` field, that will not be reflected using `auth.jwt()` until the user's JWT is refreshed."

## Custom access token hook: not used (trade-off for Ellis's record)
- The hook "runs before a token is issued and allows you to add additional claims". It is available on "Free, Pro". The page's own example reads `public.profiles` inside the hook and needs `grant ... to supabase_auth_admin` and `revoke all ... from authenticated, anon, public`.
- Effect: the role would be in every token (no per-request profile read) but only as fresh as the last refresh (up to the access-token lifetime, 1 hour by default). A demoted `super_admin` would keep the claim for that time, and the claim is exactly the kind of value a Function might trust blindly.
- Cost of not using it: one extra HTTPS call to the Data API per request (the Function reads the profile with the caller's token). Fine at this scale; to measure in the build phase.
- Decision: no hook (`docs/architecture/auth.md` §4, confirmed under D-007). The role is read per request and RLS is the check.

## Querying as the caller from a Function
- The Data API accepts the user's JWT: "Your Supabase project accepts a JWT in the `Authorization: Bearer <jwt>` header." The publishable key goes in `apikey`.
- supabase-js: `createClient(url, publishableKey, { accessToken: async () => jwt })`. The JWT page says "In the past there was a recommendation to set custom headers on the Supabase client with the `Authorization` header ... This is no longer recommended". Test `the same query through supabase-js (accessToken option)` shows the client sends `apikey: <publishable>` and `Authorization: Bearer <caller jwt>`.
- With `accessToken` set, `supabase.auth.*` is not available on that client (the library refuses it); verify the token with `jose` or a second client, as the guard does.
- The guard uses plain `fetch` to `/rest/v1/profiles?select=role&id=eq.<sub>`. PostgREST verifies the token itself, so even a token that passed our local check but was revoked a moment ago fails there with 401 (the guard maps that to 401).

## Promoting the lead (once, outside the code)
In the SQL editor, which runs as `postgres` (owner, bypasses RLS): `update public.profiles set role = 'super_admin' where id = '<uuid>';`. Find the id in Authentication > Users. The example proves this works and that the account then reads `super_admin` through its own token.
- Anyone who can open the Supabase dashboard SQL editor can promote any account. So the lead's Supabase account needs MFA. The production checklist: "Protect your Supabase account with multi-factor authentication (MFA)".
- Only the lead promotes `super_admin` (hard rule). No Function, agent or migration ever sets it.

## Sign-up abuse (open questions for the lead)
- CAPTCHA: "Supabase provides you with the option of adding CAPTCHA to your sign-in, sign-up, and password reset forms ... support for hCaptcha and Cloudflare Turnstile." It adds a third-party script (CSP) and a secret in the Supabase dashboard.
- Before User Created hook ("Free, Pro"): "inspect the incoming user object and optionally reject the request" (for example block disposable email domains). Needs an HTTP endpoint or a Postgres function.
- A stranger who signs up gets role `user`, which can read only their own profile row and cannot call any `/api/*` console route. The damage from open sign-up is mailbox spam (custom SMTP limits) and MAU count, not access.

## To verify
- The real `auth.uid()` definition and the grants on a new hosted project (the example simulates them).
- Whether the platform default for automatic grants has changed for projects created after 2026-12 (the docs say it is changing).
- Whether `GRANT ... TO service_role` is needed for anything when no secret key is used (nothing in this design uses it).
