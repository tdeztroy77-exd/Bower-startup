create table if not exists public.time_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid,
  description text,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_minutes integer,
  approved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists time_entries_user_idx on public.time_entries(user_id);

alter table public.time_entries enable row level security;

drop policy if exists time_entries_select_own on public.time_entries;
create policy time_entries_select_own on public.time_entries for select using (auth.uid() = user_id);
drop policy if exists time_entries_insert_own on public.time_entries;
create policy time_entries_insert_own on public.time_entries for insert with check (auth.uid() = user_id);
drop policy if exists time_entries_update_own on public.time_entries;
create policy time_entries_update_own on public.time_entries for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists time_entries_delete_own on public.time_entries;
create policy time_entries_delete_own on public.time_entries for delete using (auth.uid() = user_id);

notify pgrst, 'reload schema';
