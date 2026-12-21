-- Connect Settings features to maintenance work orders:
--   spaces      -> maintenance_requests.space_id
--   task_types  -> maintenance_requests.task_type_id
--
-- Idempotent: safe to apply repeatedly.

alter table public.maintenance_requests
  add column if not exists space_id uuid references public.spaces(id) on delete set null;

alter table public.maintenance_requests
  add column if not exists task_type_id uuid references public.task_types(id) on delete set null;

create index if not exists maintenance_requests_space_idx on public.maintenance_requests(space_id);
create index if not exists maintenance_requests_task_type_idx on public.maintenance_requests(task_type_id);

notify pgrst, 'reload schema';
