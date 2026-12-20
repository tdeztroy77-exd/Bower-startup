create table if not exists public.work_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  days text[] not null default '{}',
  start_time time,
  end_time time,
  timezone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists work_schedules_user_idx on public.work_schedules(user_id);

alter table public.work_schedules enable row level security;

drop policy if exists work_schedules_select_own on public.work_schedules;
create policy work_schedules_select_own on public.work_schedules for select using (auth.uid() = user_id);
drop policy if exists work_schedules_insert_own on public.work_schedules;
create policy work_schedules_insert_own on public.work_schedules for insert with check (auth.uid() = user_id);
drop policy if exists work_schedules_update_own on public.work_schedules;
create policy work_schedules_update_own on public.work_schedules for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists work_schedules_delete_own on public.work_schedules;
create policy work_schedules_delete_own on public.work_schedules for delete using (auth.uid() = user_id);

notify pgrst, 'reload schema';
