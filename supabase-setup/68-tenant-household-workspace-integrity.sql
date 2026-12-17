-- 68-tenant-household-workspace-integrity.sql
-- Enforce parent-record and workspace boundaries for tenant identity and
-- household records. RLS controls row visibility; these triggers prevent a
-- caller from attaching an otherwise-authorised child row to another
-- workspace's tenant, property or household.

create or replace function public.enforce_tenant_workspace_relationship()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_parent_user_id uuid;
  v_parent_company_id uuid;
  v_property_user_id uuid;
  v_property_company_id uuid;
  v_parent_name text;
  v_parent_email text;
  v_parent_phone text;
begin
  if private.current_bower_user_id() is null then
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

    if v_parent_company_id is null then
      if v_parent_user_id <> private.current_bower_user_id() then
        raise exception 'You cannot modify another user's tenant identity';
      end if;
    elsif not public.is_company_member(v_parent_company_id, private.current_bower_user_id()) then
      raise exception 'You are not a member of this tenant workspace';
    end if;

    if tg_op = 'INSERT' and new.user_id <> private.current_bower_user_id() then
      raise exception 'New tenant records must be attributed to the signed-in user';
    end if;

    return new;
  end if;

  if tg_table_name = 'tenant_households' then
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

      if v_property_company_id is null then
        if v_property_user_id <> private.current_bower_user_id() then
          raise exception 'You cannot create a household against another user's property';
        end if;
      elsif not public.is_company_member(v_property_company_id, private.current_bower_user_id()) then
        raise exception 'You are not a member of the property's workspace';
      end if;
    elsif new.company_id is null then
      if new.user_id <> private.current_bower_user_id() then
        raise exception 'Personal households must belong to the signed-in user';
      end if;
    elsif not public.is_company_member(new.company_id, private.current_bower_user_id()) then
      raise exception 'You are not a member of this household workspace';
    end if;

    if tg_op = 'INSERT' and new.user_id <> private.current_bower_user_id() then
      raise exception 'New households must be attributed to the signed-in user';
    end if;

    if new.primary_tenant_id is not null then
      select user_id, company_id
        into v_parent_user_id, v_parent_company_id
      from public.tenants
      where id = new.primary_tenant_id;

      if not found then
        raise exception 'Primary tenant identity does not exist';
      end if;

      if v_parent_company_id is distinct from new.company_id then
        raise exception 'Primary tenant and household must belong to the same workspace';
      end if;

      if v_parent_company_id is null and v_parent_user_id <> private.current_bower_user_id() then
        raise exception 'You cannot assign another user's tenant as primary leaseholder';
      elsif v_parent_company_id is not null
        and not public.is_company_member(v_parent_company_id, private.current_bower_user_id()) then
        raise exception 'You are not a member of the primary tenant workspace';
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
    select user_id, company_id
      into v_parent_user_id, v_parent_company_id
    from public.tenant_households
    where id = new.household_id;

    if not found then
      raise exception 'Household does not exist';
    end if;

    if new.company_id is distinct from v_parent_company_id then
      raise exception 'Household member and household must belong to the same workspace';
    end if;

    if v_parent_company_id is null then
      if v_parent_user_id <> private.current_bower_user_id() then
        raise exception 'You cannot modify another user's household';
      end if;
    elsif not public.is_company_member(v_parent_company_id, private.current_bower_user_id()) then
      raise exception 'You are not a member of this household workspace';
    end if;

    if tg_op = 'INSERT' and new.user_id <> private.current_bower_user_id() then
      raise exception 'New household members must be attributed to the signed-in user';
    end if;

    if new.tenant_id is not null then
      select user_id, company_id, full_name, email, phone
        into v_parent_user_id, v_parent_company_id, v_parent_name, v_parent_email, v_parent_phone
      from public.tenants
      where id = new.tenant_id;

      if not found then
        raise exception 'Linked tenant identity does not exist';
      end if;

      if v_parent_company_id is distinct from new.company_id then
        raise exception 'Linked tenant identity belongs to a different workspace';
      end if;

      if v_parent_company_id is null and v_parent_user_id <> private.current_bower_user_id() then
        raise exception 'You cannot link another user's tenant identity';
      elsif v_parent_company_id is not null
        and not public.is_company_member(v_parent_company_id, private.current_bower_user_id()) then
        raise exception 'You are not a member of the linked tenant workspace';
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

drop trigger if exists tenant_contacts_workspace_integrity on public.tenant_contacts;
create trigger tenant_contacts_workspace_integrity
before insert or update on public.tenant_contacts
for each row execute function public.enforce_tenant_workspace_relationship();

drop trigger if exists tenant_addresses_workspace_integrity on public.tenant_addresses;
create trigger tenant_addresses_workspace_integrity
before insert or update on public.tenant_addresses
for each row execute function public.enforce_tenant_workspace_relationship();

drop trigger if exists tenant_identifiers_workspace_integrity on public.tenant_identifiers;
create trigger tenant_identifiers_workspace_integrity
before insert or update on public.tenant_identifiers
for each row execute function public.enforce_tenant_workspace_relationship();

drop trigger if exists tenant_emergency_contacts_workspace_integrity on public.tenant_emergency_contacts;
create trigger tenant_emergency_contacts_workspace_integrity
before insert or update on public.tenant_emergency_contacts
for each row execute function public.enforce_tenant_workspace_relationship();

drop trigger if exists tenant_households_workspace_integrity on public.tenant_households;
create trigger tenant_households_workspace_integrity
before insert or update on public.tenant_households
for each row execute function public.enforce_tenant_workspace_relationship();

drop trigger if exists household_members_workspace_integrity on public.household_members;
create trigger household_members_workspace_integrity
before insert or update on public.household_members
for each row execute function public.enforce_tenant_workspace_relationship();

revoke all on function public.enforce_tenant_workspace_relationship() from public;
grant execute on function public.enforce_tenant_workspace_relationship() to authenticated;

notify pgrst, 'reload schema';
