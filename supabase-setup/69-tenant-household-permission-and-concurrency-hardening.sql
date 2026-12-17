-- 69-tenant-household-permission-and-concurrency-hardening.sql
-- Final integrity pass for tenant identity and household workflows.
-- This migration tightens the additive schema introduced in 63-68.

-- Tenant identity and household permissions follow the same property and
-- service scopes as the existing tenants table. Unit-scoped arrangements can
-- manage an individual tenant identity; household records remain property-scoped.
create or replace function public.can_manage_tenant_identity(p_tenant_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog
as $function$
  select exists (
    select 1
    from public.tenants t
    where t.id = p_tenant_id
      and (
        (t.company_id is null and t.user_id = private.current_bower_user_id())
        or (
          t.company_id is not null
          and t.property_id is not null
          and public.is_company_admin(t.company_id, private.current_bower_user_id())
          and private.can_manage_property_service(
            t.property_id,
            t.unit_id,
            array['leasing','tenant_relations']::text[]
          )
        )
      )
  );
$function$;

create or replace function public.can_manage_tenant_household(p_household_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog
as $function$
  select exists (
    select 1
    from public.tenant_households h
    where h.id = p_household_id
      and (
        (h.company_id is null and h.user_id = private.current_bower_user_id())
        or (
          h.company_id is not null
          and h.property_id is not null
          and public.is_company_admin(h.company_id, private.current_bower_user_id())
          and private.can_manage_property_service(
            h.property_id,
            null,
            array['leasing','tenant_relations']::text[]
          )
        )
        or (
          h.company_id is not null
          and h.property_id is null
          and public.is_company_admin(h.company_id, private.current_bower_user_id())
        )
      )
  );
$function$;

create or replace function public.can_manage_tenant_property(p_property_id uuid)
returns boolean
language sql
stable
security invoker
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
          and public.is_company_admin(p.company_id, private.current_bower_user_id())
          and private.can_manage_property_service(
            p.id,
            null,
            array['leasing','tenant_relations']::text[]
          )
        )
      )
  );
$function$;

revoke all on function public.can_manage_tenant_identity(uuid) from public, anon;
revoke all on function public.can_manage_tenant_household(uuid) from public, anon;
revoke all on function public.can_manage_tenant_property(uuid) from public, anon;
grant execute on function public.can_manage_tenant_identity(uuid) to authenticated;
grant execute on function public.can_manage_tenant_household(uuid) to authenticated;
grant execute on function public.can_manage_tenant_property(uuid) to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'tenant_contacts','tenant_addresses','tenant_identifiers',
    'tenant_emergency_contacts','tenant_households','household_members'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', t || '_workspace_access', t);
    execute format('drop policy if exists %I on public.%I', t || '_workspace_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_workspace_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_workspace_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_workspace_delete', t);
  end loop;
end $$;

create policy tenant_contacts_workspace_select
on public.tenant_contacts for select to authenticated
using (
  (company_id is null and user_id = private.current_bower_user_id())
  or (
    company_id is not null
    and exists (
      select 1 from public.tenants t
      where t.id = tenant_id
        and (
          (
            public.company_role(t.company_id, private.current_bower_user_id())
              in ('admin','manager','agent','viewer')
            and private.can_access_property_service(
              t.property_id,t.unit_id,array['leasing','tenant_relations']::text[]
            )
          )
          or (
            public.company_role(t.company_id, private.current_bower_user_id()) = 'accountant'
            and private.can_access_property_service(
              t.property_id,t.unit_id,array['rent_collection']::text[]
            )
          )
        )
    )
  )
);
create policy tenant_contacts_workspace_insert
on public.tenant_contacts for insert to authenticated
with check (user_id = private.current_bower_user_id() and public.can_manage_tenant_identity(tenant_id));
create policy tenant_contacts_workspace_update
on public.tenant_contacts for update to authenticated
using (public.can_manage_tenant_identity(tenant_id))
with check (public.can_manage_tenant_identity(tenant_id));

-- Postal addresses and government identifiers are restricted to personal
-- workspace owners or company administrators/managers with tenant scope.
create policy tenant_addresses_workspace_select
on public.tenant_addresses for select to authenticated
using (
  (company_id is null and user_id = private.current_bower_user_id())
  or (
    company_id is not null
    and public.is_company_admin(company_id, private.current_bower_user_id())
    and exists (
      select 1 from public.tenants t
      where t.id = tenant_id
        and public.company_role(t.company_id, private.current_bower_user_id())
          in ('admin','manager','agent','viewer')
        and private.can_access_property_service(
          t.property_id,t.unit_id,array['tenant_relations']::text[]
        )
    )
  )
);
create policy tenant_addresses_workspace_insert
on public.tenant_addresses for insert to authenticated
with check (
  user_id = private.current_bower_user_id()
  and (
    (company_id is null and public.can_manage_tenant_identity(tenant_id))
    or (
      company_id is not null
      and public.is_company_admin(company_id, private.current_bower_user_id())
      and public.can_manage_tenant_identity(tenant_id)
    )
  )
);
create policy tenant_addresses_workspace_update
on public.tenant_addresses for update to authenticated
using (
  (company_id is null and public.can_manage_tenant_identity(tenant_id))
  or (
    company_id is not null
    and public.is_company_admin(company_id, private.current_bower_user_id())
    and public.can_manage_tenant_identity(tenant_id)
  )
)
with check (
  (company_id is null and public.can_manage_tenant_identity(tenant_id))
  or (
    company_id is not null
    and public.is_company_admin(company_id, private.current_bower_user_id())
    and public.can_manage_tenant_identity(tenant_id)
  )
);

create policy tenant_identifiers_workspace_select
on public.tenant_identifiers for select to authenticated
using (
  (company_id is null and user_id = private.current_bower_user_id())
  or (
    company_id is not null
    and public.is_company_admin(company_id, private.current_bower_user_id())
    and public.can_manage_tenant_identity(tenant_id)
  )
);
create policy tenant_identifiers_workspace_insert
on public.tenant_identifiers for insert to authenticated
with check (
  user_id = private.current_bower_user_id()
  and (
    (company_id is null and public.can_manage_tenant_identity(tenant_id))
    or (
      company_id is not null
      and public.is_company_admin(company_id, private.current_bower_user_id())
      and public.can_manage_tenant_identity(tenant_id)
    )
  )
);
create policy tenant_identifiers_workspace_update
on public.tenant_identifiers for update to authenticated
using (
  (company_id is null and public.can_manage_tenant_identity(tenant_id))
  or (
    company_id is not null
    and public.is_company_admin(company_id, private.current_bower_user_id())
    and public.can_manage_tenant_identity(tenant_id)
  )
)
with check (
  (company_id is null and public.can_manage_tenant_identity(tenant_id))
  or (
    company_id is not null
    and public.is_company_admin(company_id, private.current_bower_user_id())
    and public.can_manage_tenant_identity(tenant_id)
  )
);

create policy tenant_emergency_contacts_workspace_select
on public.tenant_emergency_contacts for select to authenticated
using (
  (company_id is null and user_id = private.current_bower_user_id())
  or (
    company_id is not null
    and exists (
      select 1 from public.tenants t
      where t.id = tenant_id
        and private.can_access_property_service(
          t.property_id,t.unit_id,array['leasing','tenant_relations']::text[]
        )
    )
  )
);
create policy tenant_emergency_contacts_workspace_insert
on public.tenant_emergency_contacts for insert to authenticated
with check (user_id = private.current_bower_user_id() and public.can_manage_tenant_identity(tenant_id));
create policy tenant_emergency_contacts_workspace_update
on public.tenant_emergency_contacts for update to authenticated
using (public.can_manage_tenant_identity(tenant_id))
with check (public.can_manage_tenant_identity(tenant_id));

create policy tenant_households_workspace_select
on public.tenant_households for select to authenticated
using (
  (company_id is null and user_id = private.current_bower_user_id())
  or (
    property_id is not null
    and public.company_role(company_id, private.current_bower_user_id())
      in ('admin','manager','agent','viewer')
    and private.can_access_property_service(
      property_id,null,array['leasing','tenant_relations']::text[]
    )
  )
  or (
    company_id is not null
    and property_id is null
    and public.is_company_admin(company_id, private.current_bower_user_id())
  )
);
create policy tenant_households_workspace_insert
on public.tenant_households for insert to authenticated
with check (
  user_id = private.current_bower_user_id()
  and (
    company_id is null
    or (
      property_id is not null
      and public.is_company_admin(company_id, private.current_bower_user_id())
      and private.can_manage_property_service(
        property_id,null,array['leasing','tenant_relations']::text[]
      )
    )
    or (
      company_id is not null
      and property_id is null
      and public.is_company_admin(company_id, private.current_bower_user_id())
    )
  )
);
create policy tenant_households_workspace_update
on public.tenant_households for update to authenticated
using (public.can_manage_tenant_household(id))
with check (
  (company_id is null and user_id = private.current_bower_user_id())
  or (
    company_id is not null
    and property_id is not null
    and public.is_company_admin(company_id, private.current_bower_user_id())
    and private.can_manage_property_service(
      property_id,null,array['leasing','tenant_relations']::text[]
    )
  )
  or (
    company_id is not null
    and property_id is null
    and public.is_company_admin(company_id, private.current_bower_user_id())
  )
);

create policy household_members_workspace_select
on public.household_members for select to authenticated
using (
  (company_id is null and user_id = private.current_bower_user_id())
  or exists (
    select 1 from public.tenant_households h
    where h.id = household_id
      and (
        (h.company_id is null and h.user_id = private.current_bower_user_id())
        or (
          h.property_id is not null
          and public.company_role(h.company_id, private.current_bower_user_id())
            in ('admin','manager','agent','viewer')
          and private.can_access_property_service(
            h.property_id,null,array['leasing','tenant_relations']::text[]
          )
        )
        or (
          h.company_id is not null
          and h.property_id is null
          and public.is_company_admin(h.company_id, private.current_bower_user_id())
        )
      )
  )
);
create policy household_members_workspace_insert
on public.household_members for insert to authenticated
with check (
  user_id = private.current_bower_user_id()
  and exists (
    select 1 from public.tenant_households h
    where h.id = household_id
      and (
        (h.company_id is null and h.user_id = private.current_bower_user_id())
        or (
          h.property_id is not null
          and public.is_company_admin(h.company_id, private.current_bower_user_id())
          and private.can_manage_property_service(
            h.property_id,null,array['leasing','tenant_relations']::text[]
          )
        )
        or (
          h.company_id is not null
          and h.property_id is null
          and public.is_company_admin(h.company_id, private.current_bower_user_id())
        )
      )
  )
);
create policy household_members_workspace_update
on public.household_members for update to authenticated
using (
  exists (
    select 1 from public.tenant_households h
    where h.id = household_id
      and (
        (h.company_id is null and h.user_id = private.current_bower_user_id())
        or (
          h.property_id is not null
          and public.is_company_admin(h.company_id, private.current_bower_user_id())
          and private.can_manage_property_service(
            h.property_id,null,array['leasing','tenant_relations']::text[]
          )
        )
        or (
          h.company_id is not null
          and h.property_id is null
          and public.is_company_admin(h.company_id, private.current_bower_user_id())
        )
      )
  )
)
with check (
  exists (
    select 1 from public.tenant_households h
    where h.id = household_id
      and (
        (h.company_id is null and h.user_id = private.current_bower_user_id())
        or (
          h.property_id is not null
          and public.is_company_admin(h.company_id, private.current_bower_user_id())
          and private.can_manage_property_service(
            h.property_id,null,array['leasing','tenant_relations']::text[]
          )
        )
        or (
          h.company_id is not null
          and h.property_id is null
          and public.is_company_admin(h.company_id, private.current_bower_user_id())
        )
      )
  )
);

-- Co-tenants and primary leaseholders must always resolve to a tenant identity.
-- NOT VALID preserves existing rows while enforcing the rule on new/updated rows.
alter table public.household_members
  drop constraint if exists household_leaseholder_identity_required;
alter table public.household_members
  add constraint household_leaseholder_identity_required
  check (role not in ('primary_leaseholder','co_tenant') or tenant_id is not null)
  not valid;

-- A tenant cannot be pending/approved as the primary leaseholder of two
-- different households. Resolve any existing duplicates before this migration.
do $$
begin
  if exists (
    select tenant_id
    from public.household_members
    where tenant_id is not null
      and role = 'primary_leaseholder'
      and occupancy_status in ('pending','approved')
    group by tenant_id
    having count(*) > 1
  ) then
    raise exception 'Duplicate primary leaseholder memberships exist. Resolve household_members duplicates before applying migration 69.';
  end if;
end $$;

create unique index if not exists household_members_one_primary_tenant_active_idx
  on public.household_members (tenant_id)
  where tenant_id is not null
    and role = 'primary_leaseholder'
    and occupancy_status in ('pending','approved');

-- A household has one primary leaseholder at a time. The earlier index above
-- prevents the same tenant being primary in two households; this index closes
-- the separate race where two different tenants become primary in one household.
do $
begin
  if exists (
    select household_id
    from public.household_members
    where role = 'primary_leaseholder'
      and occupancy_status in ('pending','approved')
    group by household_id
    having count(*) > 1
  ) then
    raise exception 'Multiple active primary leaseholders exist in one household. Resolve these memberships before applying migration 69.';
  end if;
end $;

create unique index if not exists household_members_one_active_primary_per_household_idx
  on public.household_members (household_id)
  where role = 'primary_leaseholder'
    and occupancy_status in ('pending','approved');

-- Serialize primary-contact changes by tenant, not by the selected child row.
-- Advisory transaction locks avoid deadlocks between two different contacts
-- belonging to the same tenant and do not require UPDATE access to tenants.
create or replace function public.set_tenant_contact_primary(p_contact_id uuid)
returns void
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_tenant_id uuid;
  v_contact_type text;
begin
  select tenant_id
    into v_tenant_id
  from public.tenant_contacts
  where id = p_contact_id;

  if v_tenant_id is null then
    raise exception 'Tenant contact not found or unavailable';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_tenant_id::text, 0));

  select contact_type
    into v_contact_type
  from public.tenant_contacts
  where id = p_contact_id
    and tenant_id = v_tenant_id
  for update;

  if v_contact_type is null then
    raise exception 'Tenant contact not found or unavailable';
  end if;

  update public.tenant_contacts
  set is_primary = false,
      updated_at = now()
  where tenant_id = v_tenant_id
    and contact_type = v_contact_type
    and is_primary = true
    and id <> p_contact_id;

  update public.tenant_contacts
  set is_primary = true,
      updated_at = now()
  where id = p_contact_id
    and tenant_id = v_tenant_id
    and contact_type = v_contact_type;

  if not found then
    raise exception 'Tenant contact could not be made primary';
  end if;
end;
$$;

create or replace function public.set_tenant_emergency_contact_primary(p_contact_id uuid)
returns void
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_tenant_id uuid;
begin
  select tenant_id
    into v_tenant_id
  from public.tenant_emergency_contacts
  where id = p_contact_id
    and ended_at is null;

  if v_tenant_id is null then
    raise exception 'Emergency contact not found or already ended';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_tenant_id::text, 0));

  perform 1
  from public.tenant_emergency_contacts
  where id = p_contact_id
    and tenant_id = v_tenant_id
    and ended_at is null
  for update;

  if not found then
    raise exception 'Emergency contact not found or already ended';
  end if;

  update public.tenant_emergency_contacts
  set is_primary = false,
      updated_at = now()
  where tenant_id = v_tenant_id
    and is_primary = true
    and id <> p_contact_id;

  update public.tenant_emergency_contacts
  set is_primary = true,
      updated_at = now()
  where id = p_contact_id
    and tenant_id = v_tenant_id
    and ended_at is null;

  if not found then
    raise exception 'Emergency contact could not be made primary';
  end if;
end;
$$;

-- Ending the primary emergency contact and promoting the next active contact
-- happen in one transaction. The contact remains in the audit history.
create or replace function public.end_tenant_emergency_contact(p_contact_id uuid)
returns void
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_tenant_id uuid;
  v_was_primary boolean;
  v_next_contact_id uuid;
  v_ended_at timestamptz;
begin
  select tenant_id
    into v_tenant_id
  from public.tenant_emergency_contacts
  where id = p_contact_id;

  if v_tenant_id is null then
    raise exception 'Emergency contact not found';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_tenant_id::text, 0));

  select is_primary, ended_at
    into v_was_primary, v_ended_at
  from public.tenant_emergency_contacts
  where id = p_contact_id
    and tenant_id = v_tenant_id
  for update;

  if not found or v_ended_at is not null then
    raise exception 'Emergency contact is already ended or unavailable';
  end if;

  update public.tenant_emergency_contacts
  set is_primary = false,
      ended_at = now(),
      updated_at = now()
  where id = p_contact_id
    and tenant_id = v_tenant_id;

  if v_was_primary then
    select id
      into v_next_contact_id
    from public.tenant_emergency_contacts
    where tenant_id = v_tenant_id
      and ended_at is null
      and id <> p_contact_id
    order by created_at desc, id desc
    limit 1;

    if v_next_contact_id is not null then
      update public.tenant_emergency_contacts
      set is_primary = true,
          updated_at = now()
      where id = v_next_contact_id
        and tenant_id = v_tenant_id
        and ended_at is null;
    end if;
  end if;
end;
$$;

-- Approval and primary-tenant linkage are one atomic operation. Lock the
-- household first so competing approvals cannot interleave.
create or replace function public.set_household_primary_leaseholder(
  p_member_id uuid,
  p_status text
)
returns void
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_household_id uuid;
  v_household_status text;
  v_tenant_id uuid;
  v_role text;
  v_current_status text;
begin
  if p_status is null or p_status not in ('approved', 'moved_out') then
    raise exception 'Unsupported primary leaseholder status';
  end if;

  select household_id
    into v_household_id
  from public.household_members
  where id = p_member_id;

  if v_household_id is null then
    raise exception 'Household membership not found';
  end if;

  select status
    into v_household_status
  from public.tenant_households
  where id = v_household_id
  for update;

  if not found or v_household_status <> 'active' then
    raise exception 'Only active households can change primary leaseholder status';
  end if;

  select tenant_id, role, occupancy_status
    into v_tenant_id, v_role, v_current_status
  from public.household_members
  where id = p_member_id
    and household_id = v_household_id
  for update;

  if not found or v_role is distinct from 'primary_leaseholder' or v_tenant_id is null then
    raise exception 'A primary leaseholder must be linked to a tenant identity';
  end if;

  if p_status = 'approved' and v_current_status not in ('pending','approved') then
    raise exception 'Only pending or already approved primary leaseholders can be approved';
  end if;

  if p_status = 'moved_out' and v_current_status <> 'approved' then
    raise exception 'Only an approved primary leaseholder can be marked moved out';
  end if;

  if p_status = 'approved' and exists (
    select 1
    from public.household_members hm
    where hm.household_id = v_household_id
      and hm.id <> p_member_id
      and hm.role = 'primary_leaseholder'
      and hm.occupancy_status in ('pending','approved')
  ) then
    raise exception 'The current primary leaseholder must be moved out before another can be approved';
  end if;

  if p_status = 'approved' and exists (
    select 1
    from public.tenant_households h
    where h.id = v_household_id
      and h.primary_tenant_id is not null
      and h.primary_tenant_id <> v_tenant_id
  ) then
    raise exception 'The household primary tenant must be cleared before another tenant can become primary';
  end if;

  update public.household_members
  set occupancy_status = p_status,
      approved_by = case when p_status = 'approved' then private.current_bower_user_id() else approved_by end,
      approved_at = case when p_status = 'approved' then coalesce(approved_at, now()) else approved_at end,
      occupancy_start = case
        when p_status = 'approved' then coalesce(occupancy_start, current_date)
        else occupancy_start
      end,
      occupancy_end = case when p_status = 'moved_out' then current_date else null end,
      updated_at = now()
  where id = p_member_id
    and household_id = v_household_id;

  if p_status = 'approved' then
    update public.tenant_households
    set primary_tenant_id = v_tenant_id,
        updated_at = now()
    where id = v_household_id;
  else
    update public.tenant_households
    set primary_tenant_id = null,
        updated_at = now()
    where id = v_household_id
      and primary_tenant_id = v_tenant_id;
  end if;
end;
$$;

-- The workspace integrity trigger is also the history-integrity boundary:
-- identity/creator/workspace links cannot be silently reassigned on update.
create or replace function public.enforce_tenant_workspace_relationship()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $
declare
  v_parent_user_id uuid;
  v_parent_company_id uuid;
  v_parent_property_id uuid;
  v_household_property_id uuid;
  v_property_user_id uuid;
  v_property_company_id uuid;
  v_parent_name text;
  v_parent_email text;
  v_parent_phone text;
  v_service_role boolean := coalesce((auth.jwt() ->> 'role'), '') = 'service_role';
begin
  if private.current_bower_user_id() is null and not v_service_role then
    raise exception 'Authentication is required';
  end if;

  if tg_table_name in (
    'tenant_contacts',
    'tenant_addresses',
    'tenant_identifiers',
    'tenant_emergency_contacts'
  ) then
    select user_id, company_id
      into v_parent_user_id, v_parent_company_id
    from public.tenants
    where id = new.tenant_id;

    if not found then
      raise exception 'Tenant identity does not exist';
    end if;

    if new.company_id is distinct from v_parent_company_id then
      raise exception 'Tenant identity and related record must belong to the same workspace';
    end if;

    if tg_op = 'UPDATE' and (
      new.user_id is distinct from old.user_id
      or new.tenant_id is distinct from old.tenant_id
    ) then
      raise exception 'Tenant contact ownership and identity links cannot be reassigned; end or recreate the record instead';
    end if;

    if not v_service_role then
      if v_parent_company_id is null then
        if v_parent_user_id <> private.current_bower_user_id() then
          raise exception 'You cannot modify another user''s tenant identity';
        end if;
      elsif not public.is_company_member(v_parent_company_id, private.current_bower_user_id()) then
        raise exception 'You are not a member of this tenant workspace';
      end if;

      if tg_op = 'INSERT' and new.user_id <> private.current_bower_user_id() then
        raise exception 'New tenant records must be attributed to the signed-in user';
      end if;
    end if;

    return new;
  end if;

  if tg_table_name = 'tenant_households' then
    if tg_op = 'UPDATE' and (
      new.user_id is distinct from old.user_id
      or new.company_id is distinct from old.company_id
    ) then
      raise exception 'Household ownership and workspace cannot be reassigned';
    end if;

    if tg_op = 'UPDATE'
      and new.property_id is distinct from old.property_id
      and not (
        new.property_id is null
        and not exists (select 1 from public.properties p where p.id = old.property_id)
      )
      and exists (
        select 1
        from public.household_members hm
        join public.tenants t on t.id = hm.tenant_id
        where hm.household_id = new.id
          and t.property_id is distinct from new.property_id
      ) then
      raise exception 'Household property cannot change while linked tenant identities belong to another property';
    end if;

    if new.property_id is not null then
      select user_id, company_id
        into v_property_user_id, v_property_company_id
      from public.properties
      where id = new.property_id;

      if not found then
        raise exception 'Selected property does not exist';
      end if;

      if new.company_id is distinct from v_property_company_id then
        raise exception 'Household and property must belong to the same workspace';
      end if;

      if not v_service_role then
        if v_property_company_id is null then
          if v_property_user_id <> private.current_bower_user_id() then
            raise exception 'You cannot create a household against another user''s property';
          end if;
        elsif not public.is_company_member(v_property_company_id, private.current_bower_user_id()) then
          raise exception 'You are not a member of the property''s workspace';
        end if;
      end if;
    elsif new.company_id is null then
      if not v_service_role and new.user_id <> private.current_bower_user_id() then
        raise exception 'Personal households must belong to the signed-in user';
      end if;
    elsif not v_service_role and not public.is_company_member(new.company_id, private.current_bower_user_id()) then
      raise exception 'You are not a member of this household workspace';
    end if;

    if tg_op = 'INSERT' and not v_service_role and new.user_id <> private.current_bower_user_id() then
      raise exception 'New households must be attributed to the signed-in user';
    end if;

    if new.primary_tenant_id is not null then
      if new.status <> 'active' then
        raise exception 'Only active households can have a primary leaseholder';
      end if;

      select user_id, company_id, property_id
        into v_parent_user_id, v_parent_company_id, v_parent_property_id
      from public.tenants
      where id = new.primary_tenant_id;

      if not found then
        raise exception 'Primary tenant identity does not exist';
      end if;

      if v_parent_company_id is distinct from new.company_id then
        raise exception 'Primary tenant and household must belong to the same workspace';
      end if;

      if v_parent_property_id is distinct from new.property_id then
        raise exception 'Primary tenant and household must belong to the same property';
      end if;

      if not v_service_role then
        if v_parent_company_id is null and v_parent_user_id <> private.current_bower_user_id() then
          raise exception 'You cannot assign another user''s tenant as primary leaseholder';
        elsif v_parent_company_id is not null
          and not public.is_company_member(v_parent_company_id, private.current_bower_user_id()) then
          raise exception 'You are not a member of the primary tenant workspace';
        end if;
      end if;

      if not exists (
        select 1
        from public.household_members hm
        where hm.household_id = new.id
          and hm.tenant_id = new.primary_tenant_id
          and hm.role = 'primary_leaseholder'
          and hm.occupancy_status = 'approved'
      ) then
        raise exception 'Primary tenant must have an approved primary leaseholder membership';
      end if;
    end if;

    return new;
  end if;

  if tg_table_name = 'household_members' then
    if tg_op = 'UPDATE' and (
      new.user_id is distinct from old.user_id
      or new.company_id is distinct from old.company_id
      or new.household_id is distinct from old.household_id
      or new.tenant_id is distinct from old.tenant_id
    ) then
      raise exception 'Household membership identity and workspace links cannot be reassigned; end the old membership and create a new one';
    end if;

    select user_id, company_id, property_id
      into v_parent_user_id, v_parent_company_id, v_household_property_id
    from public.tenant_households
    where id = new.household_id;

    if not found then
      raise exception 'Household does not exist';
    end if;

    if new.company_id is distinct from v_parent_company_id then
      raise exception 'Household member and household must belong to the same workspace';
    end if;

    if not v_service_role then
      if v_parent_company_id is null then
        if v_parent_user_id <> private.current_bower_user_id() then
          raise exception 'You cannot modify another user''s household';
        end if;
      elsif not public.is_company_member(v_parent_company_id, private.current_bower_user_id()) then
        raise exception 'You are not a member of this household workspace';
      end if;

      if tg_op = 'INSERT' and new.user_id <> private.current_bower_user_id() then
        raise exception 'New household members must be attributed to the signed-in user';
      end if;
    end if;

    if new.role in ('primary_leaseholder','co_tenant') and new.tenant_id is null then
      raise exception 'Primary leaseholders and co-tenants must link to a tenant identity';
    end if;

    if new.tenant_id is not null then
      select user_id, company_id, property_id, full_name, email, phone
        into v_parent_user_id, v_parent_company_id, v_parent_property_id, v_parent_name, v_parent_email, v_parent_phone
      from public.tenants
      where id = new.tenant_id;

      if not found then
        raise exception 'Linked tenant identity does not exist';
      end if;

      if v_parent_company_id is distinct from new.company_id then
        raise exception 'Linked tenant identity belongs to a different workspace';
      end if;

      if v_parent_property_id is distinct from v_household_property_id then
        raise exception 'Linked tenant identity must belong to the household property';
      end if;

      if not v_service_role then
        if v_parent_company_id is null and v_parent_user_id <> private.current_bower_user_id() then
          raise exception 'You cannot link another user''s tenant identity';
        elsif v_parent_company_id is not null
          and not public.is_company_member(v_parent_company_id, private.current_bower_user_id()) then
          raise exception 'You are not a member of the linked tenant workspace';
        end if;
      end if;

      new.full_name := v_parent_name;
      new.email := v_parent_email;
      new.phone := v_parent_phone;
    end if;

    return new;
  end if;

  return new;
end;
$$;

revoke all on function public.set_tenant_contact_primary(uuid) from public;
revoke all on function public.set_tenant_emergency_contact_primary(uuid) from public;
revoke all on function public.end_tenant_emergency_contact(uuid) from public;
revoke all on function public.set_household_primary_leaseholder(uuid, text) from public;
revoke all on function public.enforce_tenant_workspace_relationship() from public, anon, authenticated, service_role;

grant execute on function public.set_tenant_contact_primary(uuid) to authenticated;
grant execute on function public.set_tenant_emergency_contact_primary(uuid) to authenticated;
grant execute on function public.end_tenant_emergency_contact(uuid) to authenticated;
grant execute on function public.set_household_primary_leaseholder(uuid, text) to authenticated;


-- Tenant, household and verification history must be archived or ended,
-- not hard-deleted through the Data API. Tenant deletion cascades into
-- rent_payments, M-Pesa transactions, portal tokens and e-signature records.
drop policy if exists "Users can delete their own tenants" on public.tenants;
drop policy if exists tenants_delete_property_service on public.tenants;

-- Contact channels have an explicit remove action in the UI. Other identity,
-- emergency-contact, household and occupancy records retain their history.
drop policy if exists tenant_contacts_workspace_delete on public.tenant_contacts;
create policy tenant_contacts_workspace_delete
on public.tenant_contacts for delete to authenticated
using (public.can_manage_tenant_identity(tenant_id));

notify pgrst, 'reload schema';
