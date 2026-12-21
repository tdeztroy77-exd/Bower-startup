-- Automation runtime log.
--
-- The automations table (98) stores rules. This table records each time a
-- rule matched and what it did, so the workspace can show a real history.
-- Idempotent: safe to apply repeatedly.

create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  automation_id uuid not null references public.automations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  trigger_event text not null,
  status text not null default 'ok' check (status in ('ok', 'failed')),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists automation_runs_user_idx on public.automation_runs(user_id, created_at desc);
create index if not exists automation_runs_automation_idx on public.automation_runs(automation_id, created_at desc);

alter table public.automation_runs enable row level security;

drop policy if exists automation_runs_select_own on public.automation_runs;
create policy automation_runs_select_own on public.automation_runs
  for select using (auth.uid() = user_id);

notify pgrst, 'reload schema';
