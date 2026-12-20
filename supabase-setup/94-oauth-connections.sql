-- OAuth connections for external providers (Google, etc.)
create table if not exists public.oauth_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  provider text not null,
  account_email text,
  access_token text,
  refresh_token text,
  expires_at timestamptz,
  scope text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create index if not exists oauth_connections_user_idx on public.oauth_connections(user_id);

alter table public.oauth_connections enable row level security;

drop policy if exists oauth_connections_select_own on public.oauth_connections;
drop policy if exists oauth_connections_insert_own on public.oauth_connections;
drop policy if exists oauth_connections_update_own on public.oauth_connections;
drop policy if exists oauth_connections_delete_own on public.oauth_connections;

create policy oauth_connections_select_own on public.oauth_connections for select using (auth.uid() = user_id);
create policy oauth_connections_insert_own on public.oauth_connections for insert with check (auth.uid() = user_id);
create policy oauth_connections_update_own on public.oauth_connections for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy oauth_connections_delete_own on public.oauth_connections for delete using (auth.uid() = user_id);

notify pgrst, 'reload schema';
