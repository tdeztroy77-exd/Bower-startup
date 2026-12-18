-- 87-protect-legal-ownership-and-preserve-company-landlord-links.sql
-- Legal-owner allocations may be created initially through the property
-- workflow, but any later change to owner identity or shares must use the
-- append-only ownership-transfer workflow. Ordinary property edits may still
-- update non-owner relationships and owner contact metadata.
-- Also preserve landlord/property CRM links belonging to other management
-- companies when one company's relationships are refreshed.

begin;

-- Keep the original validated relationship writer private to the controlled
-- wrapper below. The wrapper is SECURITY DEFINER so its nested writer runs as
-- the trusted function owner; direct table DML is rejected by the trigger.
do $block$
begin
  if to_regprocedure('public.replace_property_party_roles_unchecked(uuid,jsonb)') is null then
    alter function public.replace_property_party_roles(uuid,jsonb)
      rename to replace_property_party_roles_unchecked;
  end if;
end;
$block$;

revoke all on function public.replace_property_party_roles_unchecked(uuid,jsonb)
  from public, anon, authenticated, service_role;

create or replace function public.replace_property_party_roles(
  p_property_id uuid,
  p_relationships jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_property public.properties%rowtype;
  v_existing_owner_count integer;
  v_existing_owners jsonb;
  v_requested_owners jsonb;
  v_result jsonb;
begin
  if v_actor is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if jsonb_typeof(p_relationships) is distinct from 'array' then
    raise exception 'relationships_must_be_an_array' using errcode = '22023';
  end if;

  -- Lock the property before comparing allocations. Ownership transfers lock
  -- the same row, so an ordinary edit cannot race a transfer and replace the
  -- just-updated owner set.
  select * into v_property
    from public.properties p
   where p.id = p_property_id
   for update;
  if not found then
    raise exception 'property_not_found' using errcode = 'P0002';
  end if;

  if not (
    v_property.user_id = v_actor
    or (
      v_property.company_id is not null
      and public.company_role(v_property.company_id, v_actor) in ('admin', 'manager')
    )
  ) then
    raise exception 'property_relationship_management_forbidden' using errcode = '42501';
  end if;

  select count(*)
    into v_existing_owner_count
    from public.property_party_roles r
   where r.property_id = p_property_id
     and r.role = 'owner';

  if v_existing_owner_count > 0 then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'contact_id', r.contact_id,
          'ownership_percentage', round(r.ownership_percentage, 2)
        ) order by r.contact_id
      ),
      '[]'::jsonb
    )
    into v_existing_owners
    from public.property_party_roles r
    where r.property_id = p_property_id
      and r.role = 'owner';

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'contact_id', nullif(item->>'contact_id', '')::uuid,
          'ownership_percentage', round(nullif(item->>'ownership_percentage', '')::numeric, 2)
        ) order by nullif(item->>'contact_id', '')::uuid
      ),
      '[]'::jsonb
    )
    into v_requested_owners
    from jsonb_array_elements(p_relationships) as items(item)
    where item->>'role' = 'owner';

    if v_requested_owners is distinct from v_existing_owners then
      raise exception 'legal_ownership_changes_require_recorded_transfer'
        using errcode = '42501';
    end if;
  end if;

  -- The original function retains its full actor, workspace, contact and
  -- 100-percent allocation validation. It is callable only through this
  -- guarded SECURITY DEFINER wrapper.
  v_result := public.replace_property_party_roles_unchecked(p_property_id, p_relationships);
  return v_result;
end;
$function$;

revoke all on function public.replace_property_party_roles(uuid,jsonb) from public, anon;
grant execute on function public.replace_property_party_roles(uuid,jsonb) to authenticated;

create or replace function public.mark_property_ownership_verified()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $function$
declare
  v_owner_count integer;
  v_share_total numeric(7,2);
begin
  if new.role <> 'owner' then
    return new;
  end if;

  -- Ownership transfers are recorded events, not independent evidence of
  -- legal verification. The transfer function preserves the prior status.
  if current_setting('app.bower_ownership_transfer', true) = 'on' then
    return new;
  end if;

  select count(*), coalesce(sum(ownership_percentage), 0)
    into v_owner_count, v_share_total
    from public.property_party_roles
   where property_id = new.property_id
     and role = 'owner';

  if v_owner_count > 0 and v_share_total = 100 then
    update public.properties
       set ownership_status = 'verified'
     where id = new.property_id
       and ownership_status = 'unverified';
  end if;

  return new;
end;
$function$;

-- Direct INSERT/UPDATE/DELETE would bypass the guarded writer and the
-- ownership-transfer audit. Only the trusted SECURITY DEFINER workflows
-- (owner allocation writer and ownership-transfer recorder) may mutate rows.
create or replace function private.guard_property_party_role_mutations()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if current_user <> 'postgres' then
    raise exception 'property_party_roles_must_use_authorized_workflows'
      using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;

revoke all on function private.guard_property_party_role_mutations() from public, anon, authenticated, service_role;
drop trigger if exists guard_property_party_role_mutations_before_write on public.property_party_roles;
create trigger guard_property_party_role_mutations_before_write
  before insert or update or delete on public.property_party_roles
  for each row execute function private.guard_property_party_role_mutations();

create or replace function public.save_property_management(
  p_property_id uuid,
  p_company_id uuid,
  p_landlord_id uuid,
  p_managing_agent_id uuid,
  p_assigned_member_id uuid,
  p_relationships jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public, private
as $$
declare
  v_actor uuid := private.current_bower_user_id();
  v_property public.properties%rowtype;
  v_result jsonb;
  v_owner record;
  v_managed_landlord_id uuid;
  v_primary_landlord_id uuid;
  v_slug text;
begin
  if v_actor is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  select * into v_property from public.properties p where p.id = p_property_id for update;
  if not found then raise exception 'property_not_found' using errcode = 'P0002'; end if;

  if not (
    v_property.user_id = v_actor
    or (v_property.company_id is not null and public.company_role(v_property.company_id, v_actor) in ('admin','manager'))
  ) then
    raise exception 'property_management_forbidden' using errcode = '42501';
  end if;

  if p_company_id is not null then
    if not public.is_company_member(p_company_id, v_actor) then
      raise exception 'company_membership_required' using errcode = '42501';
    end if;
    if public.company_role(p_company_id, v_actor) not in ('admin','manager') then
      raise exception 'company_admin_or_manager_required' using errcode = '42501';
    end if;
  end if;

  if p_landlord_id is not null and not exists (
    select 1 from public.managed_landlords l
    where l.id = p_landlord_id and l.company_id = p_company_id and l.status = 'active'
  ) then
    raise exception 'landlord_must_belong_to_selected_company' using errcode = '23503';
  end if;

  if p_managing_agent_id is not null and not exists (
    select 1 from public.team_members m
    where m.id = p_managing_agent_id and m.company_id = p_company_id
      and m.status = 'active' and m.accepted_at is not null
  ) then
    raise exception 'managing_agent_must_be_an_active_company_member' using errcode = '23503';
  end if;

  if p_assigned_member_id is not null and not exists (
    select 1 from public.team_members m
    where m.id = p_assigned_member_id and m.company_id = p_company_id
      and m.status = 'active' and m.accepted_at is not null
  ) then
    raise exception 'assigned_member_must_be_an_active_company_member' using errcode = '23503';
  end if;

  update public.properties
     set company_id = p_company_id,
         managing_agent_id = p_managing_agent_id,
         assigned_member_id = p_assigned_member_id,
         updated_at = now()
   where id = p_property_id;

  v_result := public.replace_property_party_roles(p_property_id, coalesce(p_relationships, '[]'::jsonb));

  -- Rebuild this company's CRM links only. Other companies may have
  -- independent active arrangements and retain their own landlord/property
  -- relationship records.
  if p_company_id is not null then
    delete from public.managed_landlord_properties
    where property_id = p_property_id
      and company_id = p_company_id;
  end if;

  if p_company_id is not null then
    for v_owner in
      select r.id as relationship_id, r.contact_id, r.ownership_percentage, r.is_primary,
             c.name, c.email, c.phone, c.linked_user_id
        from public.property_party_roles r
        join public.contacts c on c.id = r.contact_id
       where r.property_id = p_property_id and r.role = 'owner'
       order by r.is_primary desc, r.created_at asc
    loop
      v_slug := trim(both '-' from regexp_replace(lower(v_owner.name), '[^a-z0-9]+', '-', 'g'))
                || '-' || substr(v_owner.contact_id::text, 1, 8);

      insert into public.managed_landlords (
        company_id, user_id, name, slug, units, contact_email, contact_phone,
        status, contact_id, contact_role
      ) values (
        p_company_id, v_owner.linked_user_id, v_owner.name, v_slug, 0,
        v_owner.email, v_owner.phone, 'active', v_owner.contact_id, 'owner'
      )
      on conflict (company_id, contact_id) where contact_id is not null
      do update set
        name = excluded.name,
        contact_email = excluded.contact_email,
        contact_phone = excluded.contact_phone,
        user_id = coalesce(excluded.user_id, managed_landlords.user_id),
        status = case when managed_landlords.status = 'offboarded' then 'active' else managed_landlords.status end
      returning id into v_managed_landlord_id;

      insert into public.managed_landlord_properties (
        company_id, landlord_id, property_id, property_party_role_id,
        ownership_percentage, created_by
      ) values (
        p_company_id, v_managed_landlord_id, p_property_id, v_owner.relationship_id,
        v_owner.ownership_percentage, v_actor
      );

      if v_primary_landlord_id is null then
        v_primary_landlord_id := v_managed_landlord_id;
      end if;
    end loop;
  end if;

  update public.properties
     set landlord_id = coalesce(v_primary_landlord_id, case when p_company_id is null then null else p_landlord_id end)
   where id = p_property_id;

  return v_result || jsonb_build_object(
    'company_id', p_company_id,
    'landlord_id', coalesce(v_primary_landlord_id, case when p_company_id is null then null else p_landlord_id end),
    'managing_agent_id', p_managing_agent_id,
    'assigned_member_id', p_assigned_member_id
  );
end;
$$;

revoke all on function public.save_property_management(uuid,uuid,uuid,uuid,uuid,jsonb) from public, anon;
grant execute on function public.save_property_management(uuid,uuid,uuid,uuid,uuid,jsonb) to authenticated;

comment on function public.replace_property_party_roles(uuid,jsonb) is
  'Initial legal-owner allocation and non-owner relationship writer. Existing owner identities/shares are immutable here; use the ownership-transfer workflow to change title.';

comment on function public.save_property_management(uuid,uuid,uuid,uuid,uuid,jsonb) is
  'Updates a property and rebuilds only the selected company landlord/property links; other management companies retain their own CRM relationships.';

commit;

notify pgrst, 'reload schema';
