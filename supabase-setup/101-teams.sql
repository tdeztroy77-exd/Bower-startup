create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  member_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists teams_user_idx on public.teams(user_id);

alter table public.teams enable row level security;

drop policy if exists teams_select_own on public.teams;
create policy teams_select_own on public.teams for select using (auth.uid() = user_id);
drop policy if exists teams_insert_own on public.teams;
create policy teams_insert_own on public.teams for insert with check (auth.uid() = user_id);
drop policy if exists teams_update_own on public.teams;
create policy teams_update_own on public.teams for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists teams_delete_own on public.teams;
create policy teams_delete_own on public.teams for delete using (auth.uid() = user_id);

notify pgrst, 'reload schema';
