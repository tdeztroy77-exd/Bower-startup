-- 83-workspace-property-portfolios.sql
-- Portfolios are workspace-owned groupings. They do not grant property access,
-- create legal ownership, or change management arrangements.

begin;

create table if not exists public.property_portfolios (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  -- Compatibility reference retained for existing API clients. Authorization
  -- is always evaluated against workspace_id and workspace_memberships.
  company_id uuid references public.companies(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists property_portfolios_workspace_name_uidx
  on public.property_portfolios(workspace_id, lower(name));

create index if not exists property_portfolios_created_by_idx
  on public.property_portfolios(created_by, created_at desc);

create index if not exists property_portfolios_company_idx
  on public.property_portfolios(company_id, created_at desc)
  where company_id is not null;

create table if not exists public.property_portfolio_properties (
  id uuid primary key default gen_random_uuid(),
  portfolio_id uuid not null references public.property_portfolios(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  added_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint property_portfolio_properties_unique_property unique (portfolio_id, property_id)
);

create index if not exists property_portfolio_properties_property_idx
  on public.property_portfolio_properties(property_id);

create or replace function private.assign_property_portfolio_workspace()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_workspace_id uuid;
  v_actor uuid := private.current_bower_user_id();
  v_is_service_role boolean := coalesce(auth.jwt() ->> 'role', '') = 'service_role';
begin
  if tg_op = 'UPDATE' then
    if new.workspace_id is distinct from old.workspace_id
       or new.company_id is distinct from old.company_id
       or new.created_by is distinct from old.created_by then
      raise exception 'Portfolio workspace identity is immutable';
    end if;
    new.workspace_id := old.workspace_id;
    return new;
  end if;

  if not v_is_service_role and new.created_by is distinct from v_actor then
    raise exception 'Portfolio creator must be the authenticated user';
  end if;

  if new.company_id is null then
    select w.id into v_workspace_id
    from public.workspaces w
    where w.workspace_type = 'personal'
      and w.owner_user_id = new.created_by;
  else
    select w.id into v_workspace_id
    from public.workspaces w
    where w.workspace_type = 'company'
      and w.company_id = new.company_id;
  end if;

  if v_workspace_id is null then
    raise exception 'No canonical workspace exists for this portfolio';
  end if;

  if not v_is_service_role
     and not private.can_manage_workspace_properties(v_workspace_id) then
    raise exception 'You cannot create a portfolio in this workspace' using errcode = '42501';
  end if;

  new.workspace_id := v_workspace_id;
  return new;
end;
$function$;

revoke all on function private.assign_property_portfolio_workspace() from public, anon, authenticated;
drop trigger if exists assign_property_portfolio_workspace_before_write on public.property_portfolios;
create trigger assign_property_portfolio_workspace_before_write
  before insert or update on public.property_portfolios
  for each row execute function private.assign_property_portfolio_workspace();

create or replace function private.touch_property_portfolio_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

revoke all on function private.touch_property_portfolio_updated_at() from public, anon, authenticated;
drop trigger if exists touch_property_portfolio_updated_at_before_update on public.property_portfolios;
create trigger touch_property_portfolio_updated_at_before_update
  before update on public.property_portfolios
  for each row execute function private.touch_property_portfolio_updated_at();

alter table public.property_portfolios enable row level security;
alter table public.property_portfolio_properties enable row level security;

drop policy if exists property_portfolios_select_scoped on public.property_portfolios;
create policy property_portfolios_select_scoped
  on public.property_portfolios for select to authenticated
  using (private.is_workspace_member(workspace_id));

drop policy if exists property_portfolios_insert_scoped on public.property_portfolios;
create policy property_portfolios_insert_scoped
  on public.property_portfolios for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.can_manage_workspace_properties(workspace_id)
  );

drop policy if exists property_portfolios_update_scoped on public.property_portfolios;
create policy property_portfolios_update_scoped
  on public.property_portfolios for update to authenticated
  using (private.can_manage_workspace_properties(workspace_id))
  with check (private.can_manage_workspace_properties(workspace_id));

drop policy if exists property_portfolios_delete_scoped on public.property_portfolios;
create policy property_portfolios_delete_scoped
  on public.property_portfolios for delete to authenticated
  using (private.can_manage_workspace_properties(workspace_id));

-- A portfolio link is visible only when the viewer belongs to its workspace
-- and independently has access to the linked property. A portfolio never
-- grants access to a property in another workspace.
drop policy if exists property_portfolio_properties_select_scoped on public.property_portfolio_properties;
create policy property_portfolio_properties_select_scoped
  on public.property_portfolio_properties for select to authenticated
  using (
    public.can_access_property(property_id)
    and exists (
      select 1
      from public.property_portfolios p
      where p.id = portfolio_id
        and private.is_workspace_member(p.workspace_id)
    )
  );

drop policy if exists property_portfolio_properties_insert_scoped on public.property_portfolio_properties;
create policy property_portfolio_properties_insert_scoped
  on public.property_portfolio_properties for insert to authenticated
  with check (
    added_by = private.current_bower_user_id()
    and public.can_access_property(property_id)
    and exists (
      select 1
      from public.property_portfolios p
      where p.id = portfolio_id
        and private.can_manage_workspace_properties(p.workspace_id)
    )
  );

drop policy if exists property_portfolio_properties_delete_scoped on public.property_portfolio_properties;
create policy property_portfolio_properties_delete_scoped
  on public.property_portfolio_properties for delete to authenticated
  using (
    exists (
      select 1
      from public.property_portfolios p
      where p.id = portfolio_id
        and private.can_manage_workspace_properties(p.workspace_id)
    )
  );

revoke all on public.property_portfolios, public.property_portfolio_properties from public, anon;
grant select, insert, update, delete on public.property_portfolios to authenticated;
grant select, insert, delete on public.property_portfolio_properties to authenticated;
grant all on public.property_portfolios, public.property_portfolio_properties to service_role;

comment on table public.property_portfolios is
  'Workspace-owned property groupings. Not a legal ownership or management contract.';
comment on column public.property_portfolios.workspace_id is
  'Canonical workspace owner; company_id is a compatibility reference only.';
comment on table public.property_portfolio_properties is
  'Many-to-many portfolio/property links; links never grant access to the property.';

commit;

notify pgrst, 'reload schema';
