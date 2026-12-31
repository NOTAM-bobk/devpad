-- DevPad cloud schema: username profiles, one workspace document per user,
-- and a private storage bucket for uploaded files.
--
-- All access from the app goes through the DevPad Worker, which verifies the
-- user's Supabase session and talks to Postgres with the service role. RLS is
-- still enabled so the public API keys can never read another user's rows.

create schema if not exists private;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  created_at timestamptz not null default now(),
  constraint profiles_username_format
    check (username = lower(username) and username ~ '^[a-z0-9_]{3,24}$')
);

create unique index if not exists profiles_username_key on public.profiles (username);

create table if not exists public.user_workspaces (
  user_id uuid primary key references auth.users (id) on delete cascade,
  state jsonb not null default
    '{"projects":[],"inbox":[],"workspaces":{},"tombstones":{"projects":{},"inbox":{}}}'::jsonb,
  revision bigint not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now(),
  constraint user_workspaces_state_is_object check (jsonb_typeof(state) = 'object')
);

-- Create the profile and empty workspace row as soon as an auth user is made.
-- Lives in the private schema so PostgREST cannot call it directly.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uname text := lower(
    coalesce(
      nullif(new.raw_user_meta_data ->> 'username', ''),
      split_part(coalesce(new.email, ''), '@', 1)
    )
  );
begin
  insert into public.profiles (id, username)
  values (new.id, uname)
  on conflict (id) do nothing;

  insert into public.user_workspaces (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Least privilege: the browser never calls PostgREST directly, and the
-- service role is used only inside the Worker.
revoke all on table public.profiles, public.user_workspaces from public, anon;
grant select, insert, update on table public.profiles, public.user_workspaces to authenticated;
grant select, insert, update, delete on table public.profiles, public.user_workspaces to service_role;

alter table public.profiles enable row level security;
alter table public.user_workspaces enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "workspace_select_own" on public.user_workspaces;
create policy "workspace_select_own"
  on public.user_workspaces for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "workspace_insert_own" on public.user_workspaces;
create policy "workspace_insert_own"
  on public.user_workspaces for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "workspace_update_own" on public.user_workspaces;
create policy "workspace_update_own"
  on public.user_workspaces for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Private bucket for uploaded files. Objects live at <user_id>/<resource_id>.
insert into storage.buckets (id, name, public, file_size_limit)
values ('devpad-files', 'devpad-files', false, 10485760)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit;

drop policy if exists "devpad_files_select_own" on storage.objects;
create policy "devpad_files_select_own"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'devpad-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "devpad_files_insert_own" on storage.objects;
create policy "devpad_files_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'devpad-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "devpad_files_update_own" on storage.objects;
create policy "devpad_files_update_own"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'devpad-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'devpad-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "devpad_files_delete_own" on storage.objects;
create policy "devpad_files_delete_own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'devpad-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
