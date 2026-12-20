create table if not exists public.automations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  trigger_event text not null,
  action_type text not null,
  config jsonb not null default '{}'::jsonb,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists automations_user_idx on public.automations(user_id);

alter table public.automations enable row level security;

drop policy if exists automations_select_own on public.automations;
create policy automations_select_own on public.automations for select using (auth.uid() = user_id);
drop policy if exists automations_insert_own on public.automations;
create policy automations_insert_own on public.automations for insert with check (auth.uid() = user_id);
drop policy if exists automations_update_own on public.automations;
create policy automations_update_own on public.automations for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists automations_delete_own on public.automations;
create policy automations_delete_own on public.automations for delete using (auth.uid() = user_id);

notify pgrst, 'reload schema';
