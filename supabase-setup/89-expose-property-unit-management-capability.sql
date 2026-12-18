-- 89-expose-property-unit-management-capability.sql
-- A safe boolean capability endpoint for the property detail UI. The
-- underlying private predicate remains the single source of truth for unit
-- management, including full-property management agreements.

begin;

create or replace function private.can_manage_property(target_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select exists (
    select 1 from public.properties p
    where p.id = target_property_id
      and (
        (p.company_id is null and p.user_id = private.current_bower_user_id())
        or (
          p.company_id is not null
          and not exists (
            select 1 from public.property_management_arrangements a
            where a.property_id = p.id and a.status = 'active'
          )
          and public.company_role(p.company_id, private.current_bower_user_id()) in ('admin','manager')
        )
        or exists (
          select 1 from public.property_management_arrangements a
          where a.property_id = p.id
            and a.unit_id is null
            and cardinality(a.service_scope) = 0
            and a.status = 'active'
            and public.company_role(a.company_id, private.current_bower_user_id()) in ('admin','manager')
        )
      )
  );
$function$;

-- Remove the legacy creator bypass for company-owned records. A company
-- workspace member, legal owner, assigned accepted agent or active scoped
-- management company must now establish access through an explicit relation.
create or replace function private.can_access_property(target_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select exists (
    select 1
    from public.properties p
    where p.id = target_property_id
      and (
        (p.company_id is null and p.user_id = private.current_bower_user_id())
        or (
          p.company_id is not null
          and public.is_company_member(p.company_id, private.current_bower_user_id())
        )
        or (
          p.landlord_id is not null
          and exists (
            select 1 from public.managed_landlords ml
            where ml.id = p.landlord_id
              and ml.user_id = private.current_bower_user_id()
          )
        )
        or exists (
          select 1
          from public.managed_landlord_properties mlp
          join public.managed_landlords ml on ml.id = mlp.landlord_id
          where mlp.property_id = p.id
            and ml.user_id = private.current_bower_user_id()
        )
        or (
          p.managing_agent_id is not null
          and exists (
            select 1
            from public.team_members tm
            where tm.id = p.managing_agent_id
              and tm.user_id = private.current_bower_user_id()
              and tm.status = 'active'
              and tm.accepted_at is not null
              and public.is_company_member(tm.company_id, private.current_bower_user_id())
          )
        )
        or exists (
          select 1
          from public.property_management_arrangements a
          where a.property_id = p.id
            and a.status = 'active'
            and public.is_company_member(a.company_id, private.current_bower_user_id())
        )
      )
  );
$function$;

create or replace function private.can_access_property_unit(p_property_id uuid, p_unit_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select exists (
    select 1
    from public.properties p
    where p.id = p_property_id
      and (
        (p.company_id is null and p.user_id = private.current_bower_user_id())
        or (
          p.company_id is not null
          and public.is_company_member(p.company_id, private.current_bower_user_id())
        )
        or private.can_view_legal_owner_property(p.id)
        or exists (
          select 1
          from public.property_management_arrangements a
          where a.property_id = p.id
            and a.status = 'active'
            and public.is_company_member(a.company_id, private.current_bower_user_id())
            and (a.unit_id is null or a.unit_id = p_unit_id)
        )
      )
  );
$function$;

create or replace function private.can_access_property_service(
  p_property_id uuid,
  p_unit_id uuid,
  p_services text[]
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select exists (
    select 1
    from public.properties p
    where p.id = p_property_id
      and (
        (p.company_id is null and p.user_id = private.current_bower_user_id())
        or (
          p.company_id is not null
          and not exists (
            select 1 from public.property_management_arrangements a
            where a.property_id = p.id and a.status = 'active'
          )
          and public.is_company_member(p.company_id, private.current_bower_user_id())
        )
        or exists (
          select 1
          from public.property_management_arrangements a
          where a.property_id = p.id
            and a.status = 'active'
            and public.is_company_member(a.company_id, private.current_bower_user_id())
            and (a.unit_id is null or (p_unit_id is not null and a.unit_id = p_unit_id))
            and (
              cardinality(a.service_scope) = 0
              or a.service_scope && coalesce(p_services, '{}'::text[])
            )
        )
      )
  );
$function$;

create or replace function private.can_manage_property_service(
  p_property_id uuid,
  p_unit_id uuid,
  p_services text[]
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select exists (
    select 1
    from public.properties p
    where p.id = p_property_id
      and (
        (p.company_id is null and p.user_id = private.current_bower_user_id())
        or (
          p.company_id is not null
          and not exists (
            select 1 from public.property_management_arrangements a
            where a.property_id = p.id and a.status = 'active'
          )
          and (
            public.company_role(p.company_id, private.current_bower_user_id()) in ('admin', 'manager')
            or (
              public.company_role(p.company_id, private.current_bower_user_id()) = 'agent'
              and coalesce(p_services, '{}'::text[]) && array['leasing','tenant_relations','maintenance','inspections']::text[]
            )
            or (
              public.company_role(p.company_id, private.current_bower_user_id()) = 'accountant'
              and coalesce(p_services, '{}'::text[]) && array['rent_collection','accounting']::text[]
            )
          )
        )
        or exists (
          select 1
          from public.property_management_arrangements a
          where a.property_id = p.id
            and a.status = 'active'
            and (
              public.company_role(a.company_id, private.current_bower_user_id()) in ('admin', 'manager')
              or (
                public.company_role(a.company_id, private.current_bower_user_id()) = 'agent'
                and coalesce(p_services, '{}'::text[]) && array['leasing','tenant_relations','maintenance','inspections']::text[]
              )
              or (
                public.company_role(a.company_id, private.current_bower_user_id()) = 'accountant'
                and coalesce(p_services, '{}'::text[]) && array['rent_collection','accounting']::text[]
              )
            )
            and (a.unit_id is null or (p_unit_id is not null and a.unit_id = p_unit_id))
            and (
              cardinality(a.service_scope) = 0
              or a.service_scope && coalesce(p_services, '{}'::text[])
            )
        )
      )
  );
$function$;

create or replace function private.can_manage_property_workspace(target_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select exists (
    select 1
    from public.properties p
    where p.id = target_property_id
      and (
        (p.company_id is null and p.user_id = private.current_bower_user_id())
        or (
          p.company_id is not null
          and public.company_role(p.company_id, private.current_bower_user_id()) in ('admin', 'manager')
        )
      )
  );
$function$;

create or replace function private.can_create_property_units(target_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select private.can_manage_property_workspace(target_property_id)
    or exists (
      select 1
      from public.properties p
      join public.property_management_arrangements a
        on a.property_id = p.id
      where p.id = target_property_id
        and a.unit_id is null
        and cardinality(a.service_scope) = 0
        and a.status = 'active'
        and public.company_role(a.company_id, private.current_bower_user_id()) in ('admin', 'manager')
    );
$function$;

create or replace function private.can_manage_property_unit(
  target_property_id uuid,
  target_unit_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select exists (
    select 1
    from public.properties p
    where p.id = target_property_id
      and (
        (p.company_id is null and p.user_id = private.current_bower_user_id())
        or (
          p.company_id is not null
          and public.company_role(p.company_id, private.current_bower_user_id()) in ('admin', 'manager')
        )
        or exists (
          select 1
          from public.property_management_arrangements a
          where a.property_id = p.id
            and a.status = 'active'
            and cardinality(a.service_scope) = 0
            and (a.unit_id is null or a.unit_id = target_unit_id)
            and public.company_role(a.company_id, private.current_bower_user_id()) in ('admin', 'manager')
        )
      )
  );
$function$;

revoke all on function private.can_access_property(uuid) from public, anon;
revoke all on function private.can_access_property_unit(uuid,uuid) from public, anon;
revoke all on function private.can_access_property_service(uuid,uuid,text[]) from public, anon;
revoke all on function private.can_manage_property_service(uuid,uuid,text[]) from public, anon;
grant execute on function private.can_access_property(uuid) to authenticated, service_role;
grant execute on function private.can_access_property_unit(uuid,uuid) to authenticated, service_role;
grant execute on function private.can_access_property_service(uuid,uuid,text[]) to authenticated, service_role;
grant execute on function private.can_manage_property_service(uuid,uuid,text[]) to authenticated, service_role;

revoke all on function private.can_manage_property(uuid) from public, anon;
revoke all on function private.can_manage_property_workspace(uuid) from public, anon;
revoke all on function private.can_create_property_units(uuid) from public, anon;
revoke all on function private.can_manage_property_unit(uuid,uuid) from public, anon;
grant execute on function private.can_manage_property(uuid) to authenticated, service_role;
grant execute on function private.can_manage_property_workspace(uuid) to authenticated, service_role;
grant execute on function private.can_create_property_units(uuid) to authenticated, service_role;
grant execute on function private.can_manage_property_unit(uuid,uuid) to authenticated, service_role;

create or replace function public.can_manage_property(target_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select private.can_manage_property(target_property_id);
$function$;

create or replace function public.can_create_property_units(target_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select private.can_create_property_units(target_property_id);
$function$;

create or replace function public.get_property_unit_permissions(target_property_id uuid)
returns table(unit_id uuid, can_manage boolean)
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select u.id, private.can_manage_property_unit(u.property_id, u.id)
  from public.property_units u
  where u.property_id = target_property_id
    and private.can_access_property_unit(u.property_id, u.id);
$function$;

revoke all on function public.can_manage_property(uuid) from public, anon;
revoke all on function public.can_create_property_units(uuid) from public, anon;
revoke all on function public.get_property_unit_permissions(uuid) from public, anon;
grant execute on function public.can_manage_property(uuid) to authenticated, service_role;
grant execute on function public.can_create_property_units(uuid) to authenticated, service_role;
grant execute on function public.get_property_unit_permissions(uuid) to authenticated, service_role;

drop policy if exists property_units_manage_access on public.property_units;
drop policy if exists property_units_insert_access on public.property_units;
drop policy if exists property_units_update_access on public.property_units;
drop policy if exists property_units_delete_access on public.property_units;

create policy property_units_insert_access
  on public.property_units for insert to authenticated
  with check (private.can_create_property_units(property_id));

create policy property_units_update_access
  on public.property_units for update to authenticated
  using (private.can_manage_property_unit(property_id, id))
  with check (private.can_manage_property_unit(property_id, id));

-- External managers may retire or edit their scoped units, but physical
-- deletion remains a property-workspace owner/admin operation.
create policy property_units_delete_access
  on public.property_units for delete to authenticated
  using (private.can_manage_property_workspace(property_id));

create or replace function public.guard_property_unit_identity()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if new.id is distinct from old.id
     or new.property_id is distinct from old.property_id
     or new.created_by is distinct from old.created_by then
    raise exception 'property_unit_identity_is_immutable' using errcode = '42501';
  end if;
  return new;
end;
$function$;

revoke all on function public.guard_property_unit_identity() from public, anon, authenticated;
drop trigger if exists property_unit_identity_immutable on public.property_units;
create trigger property_unit_identity_immutable
  before update of property_id, created_by on public.property_units
  for each row execute function public.guard_property_unit_identity();

comment on function public.can_manage_property(uuid) is
  'Returns the existing service-management capability used by tenant, rent, maintenance, damage and expense policies.';
comment on function public.can_create_property_units(uuid) is
  'Returns whether the current user may create units through the property workspace or an active full-property management agreement.';
comment on function public.get_property_unit_permissions(uuid) is
  'Returns per-unit management permissions only for units the current user may access. Unit-scoped full-service agreements do not grant access to other units.';

commit;

notify pgrst, 'reload schema';
