-- 84-property-ownership-transfer-history.sql
-- Record an immutable ownership-change event and replace only legal-owner
-- rows. Tenancies, balances, payments, expenses, management agreements,
-- assignments and portfolio memberships remain attached to their existing
-- records and are never transferred by this function.

begin;

create table if not exists public.property_ownership_transfers (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete restrict,
  effective_date date not null,
  reference text,
  reason text not null,
  notes text,
  evidence_document_id uuid references public.documents(id) on delete restrict,
  previous_owners jsonb not null,
  new_owners jsonb not null,
  recorded_by uuid not null references auth.users(id) on delete restrict,
  recorded_at timestamptz not null default now(),
  constraint property_ownership_transfers_previous_array check (jsonb_typeof(previous_owners) = 'array'),
  constraint property_ownership_transfers_new_array check (jsonb_typeof(new_owners) = 'array')
);

create index if not exists property_ownership_transfers_property_date_idx
  on public.property_ownership_transfers(property_id, effective_date desc, recorded_at desc);

create unique index if not exists property_ownership_transfers_reference_uidx
  on public.property_ownership_transfers(property_id, lower(reference))
  where reference is not null and btrim(reference) <> '';

create or replace function private.reject_property_ownership_transfer_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  raise exception 'Ownership transfer history is append-only' using errcode = '55000';
end;
$function$;

revoke all on function private.reject_property_ownership_transfer_mutation() from public, anon, authenticated;
drop trigger if exists property_ownership_transfers_immutable on public.property_ownership_transfers;
create trigger property_ownership_transfers_immutable
  before update or delete on public.property_ownership_transfers
  for each row execute function private.reject_property_ownership_transfer_mutation();

alter table public.property_ownership_transfers enable row level security;

create or replace function private.can_manage_property_ownership(target_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select exists (
    select 1
    from public.properties p
    where p.id = target_property_id
      and exists (
          select 1
          from public.property_party_roles r
          join public.contacts c on c.id = r.contact_id
          where r.property_id = p.id
            and r.role = 'owner'
            and c.linked_user_id = private.current_bower_user_id()
        )
  );
$function$;

revoke all on function private.can_manage_property_ownership(uuid) from public, anon;
grant execute on function private.can_manage_property_ownership(uuid) to authenticated;

create or replace function public.can_manage_property_ownership(target_property_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog, public, private
as $function$
  select private.can_manage_property_ownership(target_property_id);
$function$;

revoke all on function public.can_manage_property_ownership(uuid) from public, anon;
grant execute on function public.can_manage_property_ownership(uuid) to authenticated;

create or replace function private.can_view_property_ownership_history(
  target_property_id uuid,
  target_recorded_by uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select
    target_recorded_by = private.current_bower_user_id()
    or private.can_manage_property_ownership(target_property_id)
    or exists (
      select 1
      from public.properties p
      where p.id = target_property_id
        and private.can_manage_workspace_properties(p.workspace_id)
    );
$function$;

revoke all on function private.can_view_property_ownership_history(uuid, uuid) from public, anon;
grant execute on function private.can_view_property_ownership_history(uuid, uuid) to authenticated;

drop policy if exists property_ownership_transfers_select_access on public.property_ownership_transfers;
create policy property_ownership_transfers_select_access
on public.property_ownership_transfers for select to authenticated
using (private.can_view_property_ownership_history(property_id, recorded_by));

revoke all on public.property_ownership_transfers from public, anon, authenticated;
grant select on public.property_ownership_transfers to authenticated;

create or replace function private.record_property_ownership_transfer(
  p_property_id uuid,
  p_effective_date date,
  p_new_owners jsonb,
  p_reason text,
  p_reference text default null,
  p_notes text default null,
  p_evidence_document_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_property public.properties%rowtype;
  v_previous_owners jsonb;
  v_new_owners jsonb;
  v_owner record;
  v_managed_landlord_id uuid;
  v_primary_landlord_id uuid;
  v_slug text;
  v_owner_count integer;
  v_distinct_owner_count integer;
  v_primary_count integer;
  v_share_total numeric(9,4);
  v_transfer_id uuid;
begin
  if v_actor is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  if p_effective_date is null then
    raise exception 'ownership_transfer_effective_date_required' using errcode = '22023';
  end if;
  if p_effective_date > current_date then
    raise exception 'future_ownership_transfers_are_not_yet_supported' using errcode = '22023';
  end if;
  if nullif(btrim(p_reason), '') is null or char_length(btrim(p_reason)) > 160 then
    raise exception 'ownership_transfer_reason_required' using errcode = '22023';
  end if;
  if p_reference is not null and char_length(btrim(p_reference)) > 120 then
    raise exception 'ownership_transfer_reference_too_long' using errcode = '22023';
  end if;
  if p_notes is not null and char_length(p_notes) > 4000 then
    raise exception 'ownership_transfer_notes_too_long' using errcode = '22023';
  end if;
  if jsonb_typeof(p_new_owners) is distinct from 'array' then
    raise exception 'new_owners_must_be_an_array_of_1_to_50_records' using errcode = '22023';
  end if;

  if jsonb_array_length(p_new_owners) < 1
     or jsonb_array_length(p_new_owners) > 50 then
    raise exception 'new_owners_must_be_an_array_of_1_to_50_records' using errcode = '22023';
  end if;

  select * into v_property
  from public.properties
  where id = p_property_id
  for update;

  if not found then
    raise exception 'property_not_found' using errcode = 'P0002';
  end if;

  -- Legal ownership may be changed only by a user explicitly linked to a
  -- legal-owner contact. Workspace membership or a service-only management
  -- arrangement is not, by itself, authority to transfer legal title.
  if not private.can_manage_property_ownership(p_property_id) then
    raise exception 'property_ownership_transfer_forbidden' using errcode = '42501';
  end if;

  select count(*), count(distinct x.contact_id),
         count(*) filter (where coalesce(x.is_primary, false)),
         coalesce(sum(x.ownership_percentage), 0)
    into v_owner_count, v_distinct_owner_count, v_primary_count, v_share_total
    from jsonb_to_recordset(p_new_owners) as x(
      contact_id uuid,
      ownership_percentage numeric,
      is_primary boolean
    );

  if v_owner_count < 1
     or v_distinct_owner_count <> v_owner_count
     or v_primary_count > 1
     or v_share_total <> 100
     or exists (
       select 1
       from jsonb_to_recordset(p_new_owners) as x(
         contact_id uuid,
         ownership_percentage numeric,
         is_primary boolean
       )
       where x.contact_id is null
          or x.ownership_percentage is null
          or x.ownership_percentage <= 0
          or x.ownership_percentage > 100
          or x.ownership_percentage <> round(x.ownership_percentage, 2)
     ) then
    raise exception 'new_ownership_shares_must_be_unique_and_total_exactly_100' using errcode = '23514';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_new_owners) as x(
      contact_id uuid,
      ownership_percentage numeric,
      is_primary boolean
    )
    left join public.contacts c on c.id = x.contact_id
    where c.id is null
       or not (
         c.user_id = v_actor
         or c.linked_user_id = v_actor
         or (
           c.company_id is not null
           and public.company_role(c.company_id, v_actor) in ('admin', 'manager')
         )
       )
  ) then
    raise exception 'every_new_owner_must_be_an_accessible_legal_party' using errcode = '42501';
  end if;

  if p_evidence_document_id is not null and not exists (
    select 1 from public.documents d
    where d.id = p_evidence_document_id
      and d.property_id = p_property_id
  ) then
    raise exception 'ownership_transfer_evidence_must_belong_to_the_property' using errcode = '23503';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'contact_id', r.contact_id,
        'ownership_percentage', r.ownership_percentage,
        'is_primary', r.is_primary
      ) order by r.created_at, r.contact_id
    ),
    '[]'::jsonb
  )
  into v_previous_owners
  from public.property_party_roles r
  where r.property_id = p_property_id
    and r.role = 'owner';

  select jsonb_agg(
    jsonb_build_object(
      'contact_id', x.contact_id,
      'ownership_percentage', x.ownership_percentage,
      'is_primary', coalesce(x.is_primary, false)
    ) order by x.contact_id
  )
  into v_new_owners
  from jsonb_to_recordset(p_new_owners) as x(
    contact_id uuid,
    ownership_percentage numeric,
    is_primary boolean
  );

  insert into public.property_ownership_transfers (
    property_id, effective_date, reference, reason, notes,
    evidence_document_id, previous_owners, new_owners, recorded_by
  ) values (
    p_property_id, p_effective_date, nullif(btrim(p_reference), ''),
    btrim(p_reason), nullif(btrim(p_notes), ''),
    p_evidence_document_id, v_previous_owners, v_new_owners, v_actor
  )
  returning id into v_transfer_id;

  -- Preserve every non-owner relationship and replace the legal-owner set
  -- through the existing atomic management transaction. That transaction also
  -- rebuilds managed_landlord_properties links after owner-role IDs change.
  -- Replace legal-owner rows only. Keep manager, agent and agency role IDs
  -- stable so assignments, access rules and downstream records are unaffected.
  -- Suppress the ordinary "declared shares total 100%" status trigger
  -- while rebuilding title allocations. A transfer event is not evidence
  -- verification; the existing verification state must be preserved.
  perform set_config('app.bower_ownership_transfer', 'on', true);

  delete from public.property_party_roles
  where property_id = p_property_id and role = 'owner';

  insert into public.property_party_roles (
    user_id, property_id, contact_id, role, ownership_percentage, is_primary
  )
  select
    v_actor, p_property_id, x.contact_id, 'owner',
    x.ownership_percentage, coalesce(x.is_primary, false)
  from jsonb_to_recordset(p_new_owners) as x(
    contact_id uuid,
    ownership_percentage numeric,
    is_primary boolean
  );

  -- Rebuild only the company-to-landlord/property association records. The
  -- landlord identities are upserted by their existing company/contact key;
  -- unrelated assignments, channels, tasks, agreements and tenant records
  -- remain attached to their existing landlord/property identifiers.
  if v_property.company_id is not null then
    -- Rebuild only this property's current company CRM links. Do not remove
    -- another management company's landlord/property relationship.
    delete from public.managed_landlord_properties
    where property_id = p_property_id
      and company_id = v_property.company_id;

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
        v_property.company_id, v_owner.linked_user_id, v_owner.name, v_slug, 0,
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
        v_property.company_id, v_managed_landlord_id, p_property_id, v_owner.relationship_id,
        v_owner.ownership_percentage, v_actor
      );

      if v_primary_landlord_id is null then
        v_primary_landlord_id := v_managed_landlord_id;
      end if;
    end loop;
  end if;

  -- A recorded transfer is not independent legal verification. Preserve the
  -- property's current verification state until supporting evidence is reviewed.
  update public.properties
  set landlord_id = case
        when v_property.company_id is not null then v_primary_landlord_id
        else landlord_id
      end,
      updated_at = now()
  where id = p_property_id;

  perform set_config('app.bower_ownership_transfer', 'off', true);

  return jsonb_build_object(
    'transfer_id', v_transfer_id,
    'property_id', p_property_id,
    'effective_date', p_effective_date,
    'previous_owners', v_previous_owners,
    'new_owners', v_new_owners
  );
end;
$function$;

revoke all on function private.record_property_ownership_transfer(uuid, date, jsonb, text, text, text, uuid) from public, anon, authenticated;

create or replace function public.record_property_ownership_transfer(
  p_property_id uuid,
  p_effective_date date,
  p_new_owners jsonb,
  p_reason text,
  p_reference text default null,
  p_notes text default null,
  p_evidence_document_id uuid default null
)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public, private
as $function$
  select private.record_property_ownership_transfer(
    p_property_id, p_effective_date, p_new_owners, p_reason,
    p_reference, p_notes, p_evidence_document_id
  );
$function$;

revoke all on function public.record_property_ownership_transfer(uuid, date, jsonb, text, text, text, uuid) from public, anon;
grant execute on function public.record_property_ownership_transfer(uuid, date, jsonb, text, text, text, uuid) to authenticated;

commit;

notify pgrst, 'reload schema';
