-- 86-management-arrangement-concurrency-guard.sql
-- Serialize agreement writes per property so concurrent requests cannot
-- create overlapping unit/service/date scopes.

begin;

create or replace function public.guard_property_management_arrangement()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_is_service_role boolean := coalesce(auth.jwt() ->> 'role', '') = 'service_role';
  v_property public.properties%rowtype;
  v_conflict uuid;
begin
  if v_actor is null and not v_is_service_role then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  if tg_op = 'UPDATE' then
    if new.property_id is distinct from old.property_id
       or new.company_id is distinct from old.company_id
       or new.created_by is distinct from old.created_by then
      raise exception 'management_agreement_identity_is_immutable' using errcode = '23514';
    end if;
  end if;

  select * into v_property
  from public.properties p
  where p.id = new.property_id;

  if not found then
    raise exception 'property_not_found' using errcode = 'P0002';
  end if;

  if not v_is_service_role then
    if public.company_role(new.company_id, v_actor) not in ('admin', 'manager') then
      raise exception 'management_agreement_requires_company_admin_or_manager' using errcode = '42501';
    end if;

    if not (
      v_property.user_id = v_actor
      or (
        v_property.company_id is not null
        and public.company_role(v_property.company_id, v_actor) in ('admin', 'manager')
      )
      or private.can_access_property(new.property_id)
    ) then
      raise exception 'property_management_agreement_not_authorised' using errcode = '42501';
    end if;
  end if;

  if new.unit_id is not null and not exists (
    select 1
    from public.property_units u
    where u.id = new.unit_id
      and u.property_id = new.property_id
      and u.status <> 'inactive'
  ) then
    raise exception 'agreement_unit_must_be_an_active_unit_of_property' using errcode = '23514';
  end if;

  if new.lead_member_id is not null and not exists (
    select 1
    from public.team_members m
    join public.workspaces w
      on w.workspace_type = 'company'
     and w.company_id = m.company_id
    join public.workspace_memberships wm
      on wm.workspace_id = w.id
     and wm.user_id = m.user_id
     and wm.status = 'active'
     and wm.accepted_at is not null
    where m.id = new.lead_member_id
      and m.company_id = new.company_id
      and m.user_id is not null
      and m.status = 'active'
      and m.accepted_at is not null
  ) then
    raise exception 'lead_member_must_be_active_workspace_member_of_agency' using errcode = '23503';
  end if;

  if new.assigned_member_id is not null and not exists (
    select 1
    from public.team_members m
    join public.workspaces w
      on w.workspace_type = 'company'
     and w.company_id = m.company_id
    join public.workspace_memberships wm
      on wm.workspace_id = w.id
     and wm.user_id = m.user_id
     and wm.status = 'active'
     and wm.accepted_at is not null
    where m.id = new.assigned_member_id
      and m.company_id = new.company_id
      and m.user_id is not null
      and m.status = 'active'
      and m.accepted_at is not null
  ) then
    raise exception 'assigned_member_must_be_active_workspace_member_of_agency' using errcode = '23503';
  end if;

  -- The trigger's overlap check is a read-then-write operation. Serialize
  -- all arrangement changes for this property until the transaction ends.
  perform pg_advisory_xact_lock(hashtextextended(new.property_id::text, 9131));

  if new.status in ('pending', 'active') then
    select a.id into v_conflict
    from public.property_management_arrangements a
    where a.property_id = new.property_id
      and a.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
      and a.status in ('pending', 'active')
      and daterange(a.effective_from, coalesce(a.effective_to, 'infinity'::date), '[]')
          && daterange(new.effective_from, coalesce(new.effective_to, 'infinity'::date), '[]')
      and (a.unit_id is null or new.unit_id is null or a.unit_id = new.unit_id)
      and (
        cardinality(a.service_scope) = 0
        or cardinality(new.service_scope) = 0
        or a.service_scope && new.service_scope
      )
    limit 1;

    if v_conflict is not null then
      raise exception 'management_agreement_scope_overlaps_existing_agreement: %', v_conflict
        using errcode = '23P01';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$function$;

comment on function public.guard_property_management_arrangement() is
  'Validates management agreement scope and serializes writes per property to prevent concurrent overlapping arrangements.';

commit;

notify pgrst, 'reload schema';
