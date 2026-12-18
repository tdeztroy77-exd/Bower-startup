-- 82-property-portfolios-foundation.sql
-- A portfolio is a workspace-scoped grouping, not a legal ownership record.
-- Properties may appear in multiple portfolios without duplicating ownership,
-- tenancy, accounting, or management-agreement data.

create table if not exists public.property_portfolios (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists property_portfolios_company_name_uidx
  on public.property_portfolios(company_id, lower(name))
  where company_id is not null;

create unique index if not exists property_portfolios_personal_name_uidx
  on public.property_portfolios(created_by, lower(name))
  where company_id is null;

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

alter table public.property_portfolios enable row level security;
alter table public.property_portfolio_properties enable row level security;

drop policy if exists property_portfolios_select_scoped on public.property_portfolios;
create policy property_portfolios_select_scoped
on public.property_portfolios for select to authenticated
using (
  created_by = private.current_bower_user_id()
  or (
    company_id is not null
    and public.is_company_member(company_id, private.current_bower_user_id())
  )
);

drop policy if exists property_portfolios_insert_scoped on public.property_portfolios;
create policy property_portfolios_insert_scoped
on public.property_portfolios for insert to authenticated
with check (
  created_by = private.current_bower_user_id()
  and (
    company_id is null
    or public.company_role(company_id, private.current_bower_user_id()) in ('admin', 'manager')
  )
);

drop policy if exists property_portfolios_update_scoped on public.property_portfolios;
create policy property_portfolios_update_scoped
on public.property_portfolios for update to authenticated
using (
  created_by = private.current_bower_user_id()
  or (
    company_id is not null
    and public.company_role(company_id, private.current_bower_user_id()) in ('admin', 'manager')
  )
)
with check (
  (
    company_id is null
    and created_by = private.current_bower_user_id()
  )
  or (
    company_id is not null
    and public.company_role(company_id, private.current_bower_user_id()) in ('admin', 'manager')
  )
);

drop policy if exists property_portfolios_delete_scoped on public.property_portfolios;
create policy property_portfolios_delete_scoped
on public.property_portfolios for delete to authenticated
using (
  created_by = private.current_bower_user_id()
  or (
    company_id is not null
    and public.company_role(company_id, private.current_bower_user_id()) in ('admin', 'manager')
  )
);

-- Membership in a portfolio never grants property access by itself. Both
-- the portfolio workspace and the existing property-access predicate must
-- authorize each read or write.
drop policy if exists property_portfolio_properties_select_scoped on public.property_portfolio_properties;
create policy property_portfolio_properties_select_scoped
on public.property_portfolio_properties for select to authenticated
using (
  public.can_access_property(property_id)
  and exists (
    select 1
    from public.property_portfolios p
    where p.id = portfolio_id
      and (
        p.created_by = private.current_bower_user_id()
        or (
          p.company_id is not null
          and public.is_company_member(p.company_id, private.current_bower_user_id())
        )
      )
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
      and (
        (p.company_id is null and p.created_by = private.current_bower_user_id())
        or (
          p.company_id is not null
          and public.company_role(p.company_id, private.current_bower_user_id()) in ('admin', 'manager')
        )
      )
  )
);

drop policy if exists property_portfolio_properties_delete_scoped on public.property_portfolio_properties;
create policy property_portfolio_properties_delete_scoped
on public.property_portfolio_properties for delete to authenticated
using (
  public.can_access_property(property_id)
  and exists (
    select 1
    from public.property_portfolios p
    where p.id = portfolio_id
      and (
        (p.company_id is null and p.created_by = private.current_bower_user_id())
        or (
          p.company_id is not null
          and public.company_role(p.company_id, private.current_bower_user_id()) in ('admin', 'manager')
        )
      )
  )
);

grant select, insert, update, delete on public.property_portfolios to authenticated;
grant select, insert, delete on public.property_portfolio_properties to authenticated;
revoke all on public.property_portfolios from anon;
revoke all on public.property_portfolio_properties from anon;

comment on table public.property_portfolios is
  'Workspace-scoped property groupings. Not a legal ownership or management contract.';
comment on table public.property_portfolio_properties is
  'Many-to-many portfolio/property links; one property may belong to multiple portfolios.';

notify pgrst, 'reload schema';
