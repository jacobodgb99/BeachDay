-- Candidate migration for the build phase: public.profiles, the sign-up trigger and RLS.
-- Everything here is covered by rls.test.ts. Source for each choice: knowledge/supabase-auth-engineer/docs/.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'user' check (role in ('user', 'super_admin')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Grants and policies are two separate layers. Start from nothing, then give signed-in users SELECT only.
-- anon gets nothing. Nobody but the table owner (the SQL editor, run by the lead) can write.
revoke all on table public.profiles from anon, authenticated, service_role;
grant select on table public.profiles to authenticated;

-- The only policy: a signed-in user reads their own row. (select auth.uid()) lets Postgres evaluate it once per statement.
create policy "profiles: read own row"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

-- Creates the profile when Auth creates the user. The role is a constant: user_metadata and app_metadata are not read.
-- security definer runs as the function owner, so it can insert although no client may.
-- set search_path = '' plus schema-qualified names stops a caller from hijacking an unqualified name.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, role) values (new.id, 'user');
  return new;
end;
$$;

-- A function in public is reachable over the Data API (rpc) unless execute is revoked; PUBLIC has it by default.
revoke execute on function public.handle_new_user() from public, anon, authenticated, service_role;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
