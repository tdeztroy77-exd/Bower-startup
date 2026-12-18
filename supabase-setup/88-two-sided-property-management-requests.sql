-- 88-two-sided-property-management-requests.sql
-- A management company may request scoped access to a property without
-- already having access. The property's operating workspace (or a linked
-- legal owner) must approve before the arrangement becomes active.

begin;

alter table public.property_management_arrangements
  add column if not exists workspace_approved_at timestamptz,
  add column if not exists workspace_approved_by uuid references auth.users(id) on delete set null;

create index if not exists property_management_arrangements_company_pending_idx
  on public.property_management_arrangements(company_id, created_at desc)
  where status = 'pending';

-- Remove the broad ALL policy so the insert, company-management and
-- property-workspace approval policies remain independently reviewable.
drop policy if exists property_management_arrangements_manage_access
  on public.property_management_arrangements;

drop policy if exists property_management_arrangements_insert_access
  on public.property_management_arrangements;
create policy property_management_arrangements_insert_access
  on public.property_management_arrangements for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and public.company_role(company_id, private.current_bower_user_id()) in ('admin', 'manager')
    and (
      status = 'pending'
      or public.can_access_property(property_id)
    )
  );

drop policy if exists property_management_arrangements_update_requester_withdraw
  on public.property_management_arrangements;
create policy property_management_arrangements_update_requester_withdraw
  on public.property_management_arrangements for update to authenticated
  using (
    status = 'pending'
    and created_by = private.current_bower_user_id()
    and public.company_role(company_id, private.current_bower_user_id()) in ('admin', 'manager')
  )
  with check (
    status = 'terminated'
    and created_by = private.current_bower_user_id()
    and public.company_role(company_id, private.current_bower_user_id()) in ('admin', 'manager')
  );

drop policy if exists property_management_arrangements_update_workspace_approval
  on public.property_management_arrangements;
create policy property_management_arrangements_update_workspace_approval
  on public.property_management_arrangements for update to authenticated
  using (
    status in ('pending', 'active')
    and (
      exists (
        select 1
        from public.properties p
        where p.id = property_management_arrangements.property_id
          and (
            (p.company_id is null and p.user_id = private.current_bower_user_id())
            or (
              p.company_id is not null
              and public.company_role(p.company_id, private.current_bower_user_id()) in ('admin', 'manager')
            )
          )
      )
      or private.can_manage_property_ownership(property_id)
    )
  )
  with check (
    exists (
      select 1
      from public.properties p
      where p.id = property_management_arrangements.property_id
        and (
          (p.company_id is null and p.user_id = private.current_bower_user_id())
          or (
            p.company_id is not null
            and public.company_role(p.company_id, private.current_bower_user_id()) in ('admin', 'manager')
          )
        )
    )
    or private.can_manage_property_ownership(property_id)
  );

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
  v_is_company_manager boolean := false;
  v_is_property_manager boolean := false;
  v_can_access_property boolean := false;
  v_conflict uuid;
  v_unchanged_fields boolean;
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
    v_is_company_manager :=
      public.company_role(new.company_id, v_actor) in ('admin', 'manager');

    v_is_property_manager :=
      (v_property.company_id is null and v_property.user_id = v_actor)
      or (
        v_property.company_id is not null
        and public.company_role(v_property.company_id, v_actor) in ('admin', 'manager')
      )
      or private.can_manage_property_ownership(new.property_id);

    v_can_access_property :=
      v_is_property_manager
      or private.can_access_property(new.property_id);

    if tg_op = 'INSERT' then
      if not v_is_company_manager then
        raise exception 'management_agreement_requires_company_admin_or_manager' using errcode = '42501';
      end if;
      if new.created_by is distinct from v_actor then
        raise exception 'management_agreement_creator_must_match_authenticated_user' using errcode = '42501';
      end if;
      if not v_can_access_property and new.status <> 'pending' then
        raise exception 'new_management_company_must_request_property_access_first' using errcode = '42501';
      end if;
      new.workspace_approved_at := null;
      new.workspace_approved_by := null;
    elsif tg_op = 'UPDATE' then
      -- The property workspace (or linked legal owner) approves or declines
      -- a pending request. Only the decision fields may change.
      if old.status = 'pending'
         and new.status in ('active', 'terminated')
         and v_is_property_manager
         and old.created_by is distinct from v_actor then
        v_unchanged_fields :=
          to_jsonb(new) - array['status', 'updated_at', 'workspace_approved_at', 'workspace_approved_by']
          is not distinct from
          to_jsonb(old) - array['status', 'updated_at', 'workspace_approved_at', 'workspace_approved_by'];
        if not v_unchanged_fields then
          raise exception 'workspace_approval_can_only_change_agreement_status' using errcode = '42501';
        end if;
        new.workspace_approved_at := now();
        new.workspace_approved_by := v_actor;
        new.updated_at := now();
        return new;
      end if;

      -- The requesting company may withdraw its own pending request.
      if old.status = 'pending'
         and new.status = 'terminated'
         and old.created_by = v_actor
         and v_is_company_manager then
        v_unchanged_fields :=
          to_jsonb(new) - array['status', 'updated_at']
          is not distinct from
          to_jsonb(old) - array['status', 'updated_at'];
        if not v_unchanged_fields then
          raise exception 'requester_can_only_withdraw_pending_request' using errcode = '42501';
        end if;
        new.updated_at := now();
        return new;
      end if;

      -- The property workspace can revoke an active arrangement without
      -- requiring membership in the external management company's workspace.
      if old.status = 'active'
         and new.status = 'terminated'
         and v_is_property_manager then
        v_unchanged_fields :=
          to_jsonb(new) - array['status', 'updated_at', 'workspace_approved_at', 'workspace_approved_by']
          is not distinct from
          to_jsonb(old) - array['status', 'updated_at', 'workspace_approved_at', 'workspace_approved_by'];
        if not v_unchanged_fields then
          raise exception 'workspace_revocation_can_only_change_agreement_status' using errcode = '42501';
        end if;
        new.workspace_approved_at := now();
        new.workspace_approved_by := v_actor;
        new.updated_at := now();
        return new;
      end if;

      if not v_is_company_manager then
        raise exception 'management_agreement_requires_company_admin_or_manager' using errcode = '42501';
      end if;
      if not v_can_access_property then
        raise exception 'management_agreement_not_yet_approved_by_property_workspace' using errcode = '42501';
      end if;
      if new.workspace_approved_at is distinct from old.workspace_approved_at
         or new.workspace_approved_by is distinct from old.workspace_approved_by then
        raise exception 'workspace_approval_metadata_is_managed_by_the_database' using errcode = '42501';
      end if;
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

comment on column public.property_management_arrangements.workspace_approved_at is
  'Timestamp when the property operating workspace approved or declined the external management request.';
comment on column public.property_management_arrangements.workspace_approved_by is
  'Authenticated workspace member who approved or declined the external management request.';

commit;

notify pgrst, 'reload schema';
