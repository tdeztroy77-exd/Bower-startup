create table if not exists public.user_two_factor (
  user_id uuid primary key references auth.users(id) on delete cascade,
  secret text,
  enabled boolean not null default false,
  backup_codes text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_two_factor enable row level security;

drop policy if exists user_two_factor_select_own on public.user_two_factor;
create policy user_two_factor_select_own on public.user_two_factor for select using (auth.uid() = user_id);
drop policy if exists user_two_factor_insert_own on public.user_two_factor;
create policy user_two_factor_insert_own on public.user_two_factor for insert with check (auth.uid() = user_id);
drop policy if exists user_two_factor_update_own on public.user_two_factor;
create policy user_two_factor_update_own on public.user_two_factor for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists user_two_factor_delete_own on public.user_two_factor;
create policy user_two_factor_delete_own on public.user_two_factor for delete using (auth.uid() = user_id);

notify pgrst, 'reload schema';
