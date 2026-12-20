-- Settings: audit log + spaces + task types
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  action text not null,
  target_type text,
  target_id text,
  created_at timestamptz not null default now()
);

create index if not exists audit_log_user_idx on public.audit_log(user_id);
create index if not exists audit_log_created_idx on public.audit_log(created_at desc);

create table if not exists public.spaces (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  name text not null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists spaces_user_idx on public.spaces(user_id);

create table if not exists public.task_types (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create index if not exists task_types_user_idx on public.task_types(user_id);

-- Row-level security
alter table public.audit_log enable row level security;
alter table public.spaces enable row level security;
alter table public.task_types enable row level security;

drop policy if exists audit_log_select_own on public.audit_log;
drop policy if exists audit_log_insert_own on public.audit_log;
drop policy if exists audit_log_update_own on public.audit_log;
drop policy if exists audit_log_delete_own on public.audit_log;

create policy audit_log_select_own on public.audit_log for select using (auth.uid() = user_id);
create policy audit_log_insert_own on public.audit_log for insert with check (auth.uid() = user_id);
create policy audit_log_update_own on public.audit_log for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy audit_log_delete_own on public.audit_log for delete using (auth.uid() = user_id);

drop policy if exists spaces_select_own on public.spaces;
drop policy if exists spaces_insert_own on public.spaces;
drop policy if exists spaces_update_own on public.spaces;
drop policy if exists spaces_delete_own on public.spaces;

create policy spaces_select_own on public.spaces for select using (auth.uid() = user_id);
create policy spaces_insert_own on public.spaces for insert with check (auth.uid() = user_id);
create policy spaces_update_own on public.spaces for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy spaces_delete_own on public.spaces for delete using (auth.uid() = user_id);

drop policy if exists task_types_select_own on public.task_types;
drop policy if exists task_types_insert_own on public.task_types;
drop policy if exists task_types_update_own on public.task_types;
drop policy if exists task_types_delete_own on public.task_types;

create policy task_types_select_own on public.task_types for select using (auth.uid() = user_id);
create policy task_types_insert_own on public.task_types for insert with check (auth.uid() = user_id);
create policy task_types_update_own on public.task_types for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy task_types_delete_own on public.task_types for delete using (auth.uid() = user_id);

notify pgrst, 'reload schema';
