-- Part 3: application review lifecycle, offers and unit reservations.
-- Authenticated lifecycle writes run only through permission-checked commands.
-- Public offer responses use hashed, single-use bearer tokens and service-only RPCs.

create table if not exists public.application_offer_response_tokens (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.application_offers(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  used_at timestamptz,
  attempt_count integer not null default 0 check (attempt_count between 0 and 5),
  last_attempt_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (expires_at > created_at)
);
create unique index if not exists application_offer_response_tokens_one_live_per_offer_idx
  on public.application_offer_response_tokens(offer_id)
  where revoked_at is null and used_at is null;
create index if not exists application_offer_response_tokens_expiry_idx
  on public.application_offer_response_tokens(expires_at)
  where revoked_at is null and used_at is null;
alter table public.application_offer_response_tokens enable row level security;
revoke all on public.application_offer_response_tokens from public, anon, authenticated;
grant all on public.application_offer_response_tokens to service_role;

-- A pending-activation tenancy is not an occupied unit, but it must prevent a
-- second application from reserving the same unit while Part 4 activation runs.
drop index if exists public.tenancies_one_active_per_unit_idx;
create unique index if not exists tenancies_one_pending_or_active_per_unit_idx
  on public.tenancies(unit_id)
  where status in ('pending_activation','active') and unit_id is not null;

-- A transaction-local command marker lets trusted SECURITY DEFINER commands
-- pass lifecycle guards without opening direct authenticated table writes.
create or replace function private.guard_rental_application_state()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role'
     and current_setting('app.bower_application_command', true) is distinct from new.id::text then
    if tg_op = 'INSERT' and (
      new.status <> 'draft' or new.converted_tenancy_id is not null or new.converted_at is not null
    ) then
      raise exception 'applications_must_be_created_as_unconverted_drafts' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' then
      if new.status is distinct from old.status then
        raise exception 'application_lifecycle_requires_server_command' using errcode = '42501';
      end if;
      if new.converted_tenancy_id is distinct from old.converted_tenancy_id
         or new.converted_at is distinct from old.converted_at then
        raise exception 'application_conversion_requires_server_command' using errcode = '42501';
      end if;
      if new.created_by is distinct from old.created_by then
        raise exception 'application_creator_is_immutable' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$function$;

create or replace function private.guard_application_offer_state()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role'
     and current_setting('app.bower_application_command', true) is distinct from new.application_id::text then
    if tg_op = 'INSERT' and (
      new.status <> 'draft' or new.issued_by is not null or new.issued_at is not null
      or new.accepted_at is not null or new.declined_at is not null
      or new.supersedes_offer_id is not null
    ) then
      raise exception 'offers_must_be_created_as_unissued_drafts' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and (
      old.status <> 'draft'
      or new.status is distinct from old.status
      or new.issued_by is distinct from old.issued_by
      or new.issued_at is distinct from old.issued_at
      or new.expires_at is distinct from old.expires_at
      or new.accepted_at is distinct from old.accepted_at
      or new.declined_at is distinct from old.declined_at
      or new.supersedes_offer_id is distinct from old.supersedes_offer_id
    ) then
      raise exception 'offer_lifecycle_requires_server_command' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;

create or replace function private.guard_application_tenant_identity_link()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role'
     and current_setting('app.bower_application_command', true) is distinct from new.application_id::text
     and (
       (tg_op = 'INSERT' and (
         new.tenant_id is not null or new.linked_by is not null
         or new.linked_at is not null or new.link_method is not null
       ))
       or (tg_op = 'UPDATE' and (
         new.tenant_id is distinct from old.tenant_id
         or new.linked_by is distinct from old.linked_by
         or new.linked_at is distinct from old.linked_at
         or new.link_method is distinct from old.link_method
       ))
     ) then
    raise exception 'tenant_identity_link_requires_conversion_command' using errcode = '42501';
  end if;
  return new;
end;
$function$;

-- Locking and integrity checks are repeated on every held reservation write.
-- Accepted offers receive a 48-hour conversion window; pending/active tenancies
-- independently block another reservation for the same unit.
create or replace function private.guard_unit_reservation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_unit_status text;
  v_application_unit_id uuid;
  v_application_status text;
  v_offer_application_id uuid;
  v_offer_status text;
  v_offer_expires_at timestamptz;
  v_offer_accepted_at timestamptz;
begin
  if new.status <> 'held' then
    return new;
  end if;

  if new.expires_at <= now() then
    raise exception 'reservation_expiry_must_be_future' using errcode = '23514';
  end if;

  select status into v_unit_status
    from public.property_units where id = new.unit_id for update;
  if not found or v_unit_status <> 'vacant' then
    raise exception 'unit_not_available_for_reservation' using errcode = '23514';
  end if;

  update public.unit_reservations
     set status = 'expired', released_at = now()
   where unit_id = new.unit_id and status = 'held'
     and expires_at <= now() and id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid);

  if exists (
    select 1 from public.tenancies t
     where t.unit_id = new.unit_id
       and t.status in ('pending_activation','active')
  ) then
    raise exception 'unit_has_pending_or_active_tenancy' using errcode = '23514';
  end if;

  select unit_id, status into v_application_unit_id, v_application_status
    from public.rental_applications where id = new.application_id;
  if not found or v_application_unit_id is distinct from new.unit_id then
    raise exception 'reservation_application_unit_mismatch' using errcode = '23514';
  end if;
  if v_application_status not in ('offer_pending','offer_accepted') then
    raise exception 'reservation_requires_current_offer_stage' using errcode = '23514';
  end if;

  select application_id, status, expires_at, accepted_at
    into v_offer_application_id, v_offer_status, v_offer_expires_at, v_offer_accepted_at
    from public.application_offers where id = new.offer_id;
  if not found or v_offer_application_id <> new.application_id then
    raise exception 'reservation_offer_application_mismatch_or_expired' using errcode = '23514';
  end if;

  if v_offer_status = 'issued' then
    if v_offer_expires_at is null or v_offer_expires_at <= now()
       or new.expires_at > v_offer_expires_at then
      raise exception 'reservation_offer_application_mismatch_or_expired' using errcode = '23514';
    end if;
  elsif v_offer_status = 'accepted' then
    if v_offer_accepted_at is null
       or new.expires_at > v_offer_accepted_at + interval '48 hours' then
      raise exception 'accepted_offer_reservation_window_invalid' using errcode = '23514';
    end if;
  else
    raise exception 'reservation_offer_application_mismatch_or_expired' using errcode = '23514';
  end if;

  return new;
end;
$function$;

create or replace function public.transition_rental_application(
  p_application_id uuid,
  p_to_status text,
  p_reason_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_application public.rental_applications%rowtype;
  v_allowed boolean := false;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_application_id is null or p_to_status is null then
    raise exception 'application_transition_input_required' using errcode = '22023';
  end if;
  if not private.has_application_permission(p_application_id, 'make_decisions') then
    raise exception 'application_decision_permission_denied' using errcode = '42501';
  end if;

  select * into v_application
    from public.rental_applications
   where id = p_application_id
   for update;
  if not found then
    raise exception 'rental_application_not_found' using errcode = '23503';
  end if;

  v_allowed := case v_application.status
    when 'draft' then p_to_status in ('submitted','withdrawn')
    when 'submitted' then p_to_status in ('in_review','withdrawn')
    when 'in_review' then p_to_status in ('information_required','screening','rejected','withdrawn')
    when 'information_required' then p_to_status in ('in_review','withdrawn')
    when 'screening' then p_to_status in ('in_review','rejected','withdrawn')
    else false
  end;
  if not v_allowed then
    raise exception 'invalid_application_status_transition' using errcode = '23514';
  end if;

  if p_to_status = 'submitted' and not exists (
    select 1 from public.application_applicants a
     where a.application_id = p_application_id
       and a.applicant_role = 'primary'
       and a.identity_payload_ciphertext is not null
       and a.consent_version is not null
       and a.consented_at is not null
  ) then
    raise exception 'primary_applicant_and_consent_required_before_submission' using errcode = '23514';
  end if;

  if p_to_status = 'information_required' and p_reason_code is distinct from 'missing_information' then
    raise exception 'information_required_reason_code_invalid' using errcode = '22023';
  elsif p_to_status = 'screening' and p_reason_code is distinct from 'screening_required' then
    raise exception 'screening_reason_code_invalid' using errcode = '22023';
  elsif p_to_status = 'rejected' and (p_reason_code is null or p_reason_code not in ('eligibility_not_met','duplicate_application','property_unavailable','other')) then
    raise exception 'rejection_reason_code_required' using errcode = '22023';
  elsif p_to_status = 'withdrawn' and (p_reason_code is null or p_reason_code not in ('applicant_withdrew','staff_withdrew','other')) then
    raise exception 'withdrawal_reason_code_required' using errcode = '22023';
  elsif p_to_status in ('submitted','in_review') and p_reason_code is not null then
    raise exception 'reason_code_not_allowed_for_transition' using errcode = '22023';
  end if;

  perform set_config('app.bower_application_command', p_application_id::text, true);

  update public.rental_applications
     set status = p_to_status,
         submitted_at = case when p_to_status = 'submitted' then coalesce(submitted_at, now()) else submitted_at end,
         decided_at = case when p_to_status in ('rejected','withdrawn') then now() else decided_at end,
         decision_reason_code = case when p_to_status in ('rejected','withdrawn') then p_reason_code else null end,
         updated_at = now()
   where id = p_application_id;

  if p_to_status in ('rejected','withdrawn') then
    update public.application_intake_tokens
       set revoked_at = coalesce(revoked_at, now())
     where application_id = p_application_id;
  end if;

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type,
    from_status, to_status, reason_code, safe_metadata
  )
  values (
    p_application_id, v_actor, 'staff', 'application_status_changed',
    v_application.status, p_to_status, p_reason_code,
    jsonb_build_object('from_status', v_application.status, 'to_status', p_to_status)
  );

  return jsonb_build_object('application_id', p_application_id, 'from_status', v_application.status, 'status', p_to_status);
end;
$function$;
revoke all on function public.transition_rental_application(uuid, text, text) from public, anon;
grant execute on function public.transition_rental_application(uuid, text, text) to authenticated;


create or replace function public.create_and_issue_application_offer(
  p_application_id uuid,
  p_rent_amount numeric,
  p_deposit_amount numeric,
  p_other_fees jsonb,
  p_currency text,
  p_lease_start_date date,
  p_lease_end_date date,
  p_terms_ciphertext text,
  p_expires_at timestamptz,
  p_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_application public.rental_applications%rowtype;
  v_previous_offer_id uuid;
  v_previous_offer_status text;
  v_offer_id uuid;
  v_reservation_id uuid;
  v_version integer;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_application_id is null or p_rent_amount is null or p_deposit_amount is null
     or p_currency is null or p_lease_start_date is null or p_terms_ciphertext is null
     or p_expires_at is null or p_token_hash is null then
    raise exception 'application_offer_input_required' using errcode = '22023';
  end if;
  if not private.has_application_permission(p_application_id, 'manage_offers') then
    raise exception 'application_offer_permission_denied' using errcode = '42501';
  end if;
  if p_rent_amount <= 0 or p_rent_amount > 1000000000
     or p_deposit_amount < 0 or p_deposit_amount > 1000000000
     or p_currency !~ '^[A-Z]{3}$'
     or p_lease_start_date < current_date
     or (p_lease_end_date is not null and p_lease_end_date < p_lease_start_date)
     or p_expires_at < now() + interval '1 hour'
     or p_expires_at > now() + interval '30 days'
     or p_terms_ciphertext !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$'
     or length(p_terms_ciphertext) > 32768
     or p_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'application_offer_terms_or_dates_invalid' using errcode = '22023';
  end if;
  if jsonb_typeof(p_other_fees) is distinct from 'array' then
    raise exception 'application_offer_fees_must_be_array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_other_fees) > 10 then
    raise exception 'application_offer_has_too_many_fees' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_other_fees) fee(value)
     where jsonb_typeof(fee.value) is distinct from 'object'
  ) then
    raise exception 'application_offer_fee_shape_invalid' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_other_fees) fee(value)
     where (select count(*) from jsonb_object_keys(fee.value)) <> 2
        or not (fee.value ? 'label')
        or not (fee.value ? 'amount')
        or length(btrim(coalesce(fee.value ->> 'label',''))) not between 1 and 100
        or coalesce(fee.value ->> 'amount','') !~ '^[0-9]+([.][0-9]{1,2})?
  ) then
    raise exception 'application_offer_fee_shape_invalid' using errcode = '22023';
  end if;

  select * into v_application
    from public.rental_applications
   where id = p_application_id
   for update;
  if not found then
    raise exception 'rental_application_not_found' using errcode = '23503';
  end if;
  if v_application.status not in ('in_review','screening','offer_pending') or v_application.unit_id is null then
    raise exception 'application_not_ready_for_offer' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.tenancies t
     where t.unit_id = v_application.unit_id
       and t.status in ('pending_activation','active')
  ) then
    raise exception 'unit_has_pending_or_active_tenancy' using errcode = '23514';
  end if;

  select o.id, o.status
    into v_previous_offer_id, v_previous_offer_status
    from public.application_offers o
   where o.application_id = p_application_id
     and o.status in ('draft','issued','accepted')
   order by o.version desc
   limit 1
   for update;
  if v_previous_offer_status = 'accepted' then
    raise exception 'accepted_offer_cannot_be_replaced' using errcode = '23514';
  end if;

  perform set_config('app.bower_application_command', p_application_id::text, true);

  if v_previous_offer_id is not null then
    update public.application_offers
       set status = 'superseded', updated_at = now()
     where id = v_previous_offer_id;
    update public.unit_reservations
       set status = 'released', released_at = now()
     where offer_id = v_previous_offer_id and status = 'held';
    update public.application_offer_response_tokens
       set revoked_at = coalesce(revoked_at, now())
     where offer_id = v_previous_offer_id
       and used_at is null;
  end if;

  select coalesce(max(o.version), 0) + 1 into v_version
    from public.application_offers o
   where o.application_id = p_application_id;

  insert into public.application_offers (
    application_id, version, status, rent_amount, deposit_amount,
    other_fees, currency, lease_start_date, lease_end_date,
    terms_ciphertext, supersedes_offer_id
  )
  values (
    p_application_id, v_version, 'draft', p_rent_amount, p_deposit_amount,
    p_other_fees, p_currency, p_lease_start_date, p_lease_end_date,
    p_terms_ciphertext, v_previous_offer_id
  )
  returning id into v_offer_id;

  update public.application_offers
     set status = 'issued',
         issued_by = v_actor,
         issued_at = now(),
         expires_at = p_expires_at,
         updated_at = now()
   where id = v_offer_id;

  if v_application.status <> 'offer_pending' then
    update public.rental_applications
       set status = 'offer_pending', updated_at = now()
     where id = p_application_id;
  end if;

  insert into public.unit_reservations (
    unit_id, application_id, offer_id, status, expires_at, created_by
  )
  values (
    v_application.unit_id, p_application_id, v_offer_id, 'held', p_expires_at, v_actor
  )
  returning id into v_reservation_id;

  insert into public.application_offer_response_tokens (
    offer_id, token_hash, expires_at, created_by
  )
  values (v_offer_id, p_token_hash, p_expires_at, v_actor);

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type,
    from_status, to_status, safe_metadata
  )
  values (
    p_application_id, v_actor, 'staff', 'offer_issued',
    v_application.status, 'offer_pending',
    jsonb_build_object('offer_id', v_offer_id, 'version', v_version, 'reservation_id', v_reservation_id, 'expires_at', p_expires_at)
  );

  return jsonb_build_object(
    'offer_id', v_offer_id,
    'reservation_id', v_reservation_id,
    'version', v_version,
    'expires_at', p_expires_at
  );
end;
$function$;
revoke all on function public.create_and_issue_application_offer(uuid, numeric, numeric, jsonb, text, date, date, text, timestamptz, text) from public, anon;
grant execute on function public.create_and_issue_application_offer(uuid, numeric, numeric, jsonb, text, date, date, text, timestamptz, text) to authenticated;


create or replace function public.list_application_offer_metadata(p_application_id uuid)
returns table (
  offer_id uuid,
  version integer,
  status text,
  issued_at timestamptz,
  expires_at timestamptz,
  accepted_at timestamptz,
  declined_at timestamptz,
  supersedes_offer_id uuid,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog
as $function$
begin
  if private.current_bower_user_id() is null
     or not private.has_application_permission(p_application_id, 'manage_offers') then
    raise exception 'application_offer_permission_denied' using errcode = '42501';
  end if;

  return query
  select o.id, o.version, o.status, o.issued_at, o.expires_at,
         o.accepted_at, o.declined_at, o.supersedes_offer_id, o.created_at
    from public.application_offers o
   where o.application_id = p_application_id
   order by o.version desc;
end;
$function$;
revoke all on function public.list_application_offer_metadata(uuid) from public, anon;
grant execute on function public.list_application_offer_metadata(uuid) to authenticated;


create or replace function public.get_application_offer_public_details(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_offer public.application_offers%rowtype;
  v_application_reference text;
  v_property_name text;
  v_property_address text;
  v_property_city text;
  v_property_county text;
  v_property_country text;
  v_unit_code text;
  v_unit_name text;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then
    return jsonb_build_object('ok', false);
  end if;

  perform 1
    from public.application_offer_response_tokens t
   where t.token_hash = p_token_hash
     and t.revoked_at is null
     and t.used_at is null
     and t.attempt_count < 5
     and t.expires_at > now()
   for update;
  if not found then
    return jsonb_build_object('ok', false);
  end if;

  select o.* into v_offer
    from public.application_offer_response_tokens t
    join public.application_offers o on o.id = t.offer_id
    join public.rental_applications a on a.id = o.application_id
   where t.token_hash = p_token_hash
     and t.revoked_at is null and t.used_at is null
     and t.expires_at > now()
     and o.status = 'issued' and o.expires_at > now()
     and a.status = 'offer_pending';

  if not found then
    return jsonb_build_object('ok', false);
  end if;

  select a.application_reference, p.name, p.address, p.city, p.county, p.country,
         u.unit_code, u.name
    into v_application_reference, v_property_name, v_property_address,
         v_property_city, v_property_county, v_property_country, v_unit_code, v_unit_name
    from public.rental_applications a
    join public.properties p on p.id = a.property_id
    left join public.property_units u on u.id = a.unit_id
   where a.id = v_offer.application_id;

  return jsonb_build_object(
    'ok', true,
    'offer_id', v_offer.id,
    'application_reference', v_application_reference,
    'property', jsonb_build_object(
      'name', v_property_name, 'address', v_property_address,
      'city', v_property_city, 'county', v_property_county, 'country', v_property_country
    ),
    'unit', jsonb_build_object('unit_code', v_unit_code, 'name', v_unit_name),
    'rent_amount', v_offer.rent_amount,
    'deposit_amount', v_offer.deposit_amount,
    'other_fees', v_offer.other_fees,
    'currency', v_offer.currency,
    'lease_start_date', v_offer.lease_start_date,
    'lease_end_date', v_offer.lease_end_date,
    'expires_at', v_offer.expires_at,
    'terms_ciphertext', v_offer.terms_ciphertext
  );
end;
$function$;
revoke all on function public.get_application_offer_public_details(text) from public, anon, authenticated;
grant execute on function public.get_application_offer_public_details(text) to service_role;


create or replace function public.respond_to_application_offer(
  p_token_hash text,
  p_decision text,
  p_acceptance_consent_version text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_offer_id uuid;
  v_application_id uuid;
  v_token public.application_offer_response_tokens%rowtype;
  v_offer public.application_offers%rowtype;
  v_application public.rental_applications%rowtype;
  v_next_status text;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_decision is null or p_decision not in ('accept','decline') then
    raise exception 'application_offer_response_invalid' using errcode = '22023';
  end if;
  if p_decision = 'accept' and (
    p_acceptance_consent_version is null
    or p_acceptance_consent_version !~ '^[A-Za-z0-9._-]{1,80}$'
  ) then
    raise exception 'offer_acceptance_consent_version_required' using errcode = '22023';
  end if;

  -- Consistent lock order across issue, response and expiry commands:
  -- application -> offer -> token.
  select offer_id into v_offer_id
    from public.application_offer_response_tokens
   where token_hash = p_token_hash;
  if not found then
    return jsonb_build_object('ok', false);
  end if;

  select application_id into v_application_id
    from public.application_offers
   where id = v_offer_id;
  if not found then
    return jsonb_build_object('ok', false);
  end if;

  select * into v_application
    from public.rental_applications
   where id = v_application_id
   for update;
  if not found then
    return jsonb_build_object('ok', false);
  end if;

  select * into v_offer
    from public.application_offers
   where id = v_offer_id
   for update;
  if not found then
    return jsonb_build_object('ok', false);
  end if;

  select * into v_token
    from public.application_offer_response_tokens
   where token_hash = p_token_hash
   for update;
  if not found or v_token.revoked_at is not null or v_token.used_at is not null
     or v_token.attempt_count >= 5 then
    return jsonb_build_object('ok', false);
  end if;

  if v_token.expires_at <= now() or v_offer.expires_at <= now() then
    update public.application_offer_response_tokens
       set revoked_at = now(), last_attempt_at = now()
     where id = v_token.id;
    if v_offer.status = 'issued' and v_application.status = 'offer_pending' then
      update public.application_offers
         set status = 'expired', updated_at = now()
       where id = v_offer.id;
      update public.rental_applications
         set status = 'expired', decided_at = now(), decision_reason_code = 'offer_expired', updated_at = now()
       where id = v_application.id;
      update public.unit_reservations
         set status = 'expired', released_at = now()
       where offer_id = v_offer.id and status = 'held';
      insert into public.application_events (
        application_id, actor_type, event_type, from_status, to_status, reason_code, safe_metadata
      )
      values (
        v_application.id, 'system', 'offer_expired', 'offer_pending', 'expired', 'offer_expired',
        jsonb_build_object('offer_id', v_offer.id)
      );
    end if;
    return jsonb_build_object('ok', false, 'expired', true);
  end if;

  if v_offer.status <> 'issued' or v_application.status <> 'offer_pending' then
    update public.application_offer_response_tokens
       set revoked_at = now(),
           attempt_count = least(attempt_count + 1, 5),
           last_attempt_at = now()
     where id = v_token.id;
    return jsonb_build_object('ok', false);
  end if;

  if p_decision = 'accept' then
    update public.application_offers
       set status = 'accepted',
           accepted_at = now(),
           applicant_consent_version = p_acceptance_consent_version,
           updated_at = now()
     where id = v_offer.id;
    update public.rental_applications
       set status = 'offer_accepted', decided_at = now(), decision_reason_code = null, updated_at = now()
     where id = v_application.id;
    update public.unit_reservations
       set expires_at = greatest(expires_at, now() + interval '48 hours')
     where offer_id = v_offer.id and status = 'held';
    v_next_status := 'offer_accepted';
  else
    update public.application_offers
       set status = 'declined', declined_at = now(), updated_at = now()
     where id = v_offer.id;
    update public.rental_applications
       set status = 'offer_declined', decided_at = now(), decision_reason_code = 'applicant_declined', updated_at = now()
     where id = v_application.id;
    update public.unit_reservations
       set status = 'released', released_at = now()
     where offer_id = v_offer.id and status = 'held';
    v_next_status := 'offer_declined';
  end if;

  update public.application_offer_response_tokens
     set used_at = now(), last_attempt_at = now()
   where id = v_token.id;

  insert into public.application_events (
    application_id, actor_type, event_type, from_status, to_status, safe_metadata
  )
  values (
    v_application.id, 'applicant', 'offer_' || p_decision,
    'offer_pending', v_next_status,
    jsonb_build_object('offer_id', v_offer.id, 'version', v_offer.version)
  );

  return jsonb_build_object('ok', true, 'status', v_next_status);
end;
$function$;
revoke all on function public.respond_to_application_offer(text, text, text) from public, anon, authenticated;
grant execute on function public.respond_to_application_offer(text, text, text) to service_role;


create or replace function public.expire_stale_application_offers()
returns integer
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_application_id uuid;
  v_offer public.application_offers%rowtype;
  v_count integer := 0;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  -- Lock applications first to match issue/respond lock order.
  for v_application_id in
    select a.id
      from public.rental_applications a
     where a.status = 'offer_pending'
       and exists (
         select 1 from public.application_offers o
          where o.application_id = a.id
            and o.status = 'issued'
            and o.expires_at <= now()
       )
     order by a.id
     for update of a skip locked
  loop
    select * into v_offer
      from public.application_offers
     where application_id = v_application_id
       and status = 'issued'
       and expires_at <= now()
     order by expires_at
     limit 1
     for update;
    if not found then
      continue;
    end if;

    update public.application_offers
       set status = 'expired', updated_at = now()
     where id = v_offer.id;
    update public.rental_applications
       set status = 'expired', decided_at = now(), decision_reason_code = 'offer_expired', updated_at = now()
     where id = v_application_id and status = 'offer_pending';
    update public.unit_reservations
       set status = 'expired', released_at = now()
     where offer_id = v_offer.id and status = 'held';
    update public.application_offer_response_tokens
       set revoked_at = coalesce(revoked_at, now())
     where offer_id = v_offer.id and used_at is null;
    insert into public.application_events (
      application_id, actor_type, event_type, from_status, to_status, reason_code, safe_metadata
    )
    values (
      v_application_id, 'system', 'offer_expired', 'offer_pending', 'expired', 'offer_expired',
      jsonb_build_object('offer_id', v_offer.id)
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$function$;
revoke all on function public.expire_stale_application_offers() from public, anon, authenticated;
grant execute on function public.expire_stale_application_offers() to service_role;


notify pgrst, 'reload schema';

        or (fee.value ->> 'amount')::numeric > 1000000000
  ) then
    raise exception 'application_offer_fee_shape_invalid' using errcode = '22023';
  end if;

  select * into v_application
    from public.rental_applications
   where id = p_application_id
   for update;
  if not found then
    raise exception 'rental_application_not_found' using errcode = '23503';
  end if;
  if v_application.status not in ('in_review','screening','offer_pending') or v_application.unit_id is null then
    raise exception 'application_not_ready_for_offer' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.tenancies t
     where t.unit_id = v_application.unit_id
       and t.status in ('pending_activation','active')
  ) then
    raise exception 'unit_has_pending_or_active_tenancy' using errcode = '23514';
  end if;

  select o.id, o.status
    into v_previous_offer_id, v_previous_offer_status
    from public.application_offers o
   where o.application_id = p_application_id
     and o.status in ('draft','issued','accepted')
   order by o.version desc
   limit 1
   for update;
  if v_previous_offer_status = 'accepted' then
    raise exception 'accepted_offer_cannot_be_replaced' using errcode = '23514';
  end if;

  perform set_config('app.bower_application_command', p_application_id::text, true);

  if v_previous_offer_id is not null then
    update public.application_offers
       set status = 'superseded', updated_at = now()
     where id = v_previous_offer_id;
    update public.unit_reservations
       set status = 'released', released_at = now()
     where offer_id = v_previous_offer_id and status = 'held';
    update public.application_offer_response_tokens
       set revoked_at = coalesce(revoked_at, now())
     where offer_id = v_previous_offer_id
       and used_at is null;
  end if;

  select coalesce(max(o.version), 0) + 1 into v_version
    from public.application_offers o
   where o.application_id = p_application_id;

  insert into public.application_offers (
    application_id, version, status, rent_amount, deposit_amount,
    other_fees, currency, lease_start_date, lease_end_date,
    terms_ciphertext, supersedes_offer_id
  )
  values (
    p_application_id, v_version, 'draft', p_rent_amount, p_deposit_amount,
    p_other_fees, p_currency, p_lease_start_date, p_lease_end_date,
    p_terms_ciphertext, v_previous_offer_id
  )
  returning id into v_offer_id;

  update public.application_offers
     set status = 'issued',
         issued_by = v_actor,
         issued_at = now(),
         expires_at = p_expires_at,
         updated_at = now()
   where id = v_offer_id;

  if v_application.status <> 'offer_pending' then
    update public.rental_applications
       set status = 'offer_pending', updated_at = now()
     where id = p_application_id;
  end if;

  insert into public.unit_reservations (
    unit_id, application_id, offer_id, status, expires_at, created_by
  )
  values (
    v_application.unit_id, p_application_id, v_offer_id, 'held', p_expires_at, v_actor
  )
  returning id into v_reservation_id;

  insert into public.application_offer_response_tokens (
    offer_id, token_hash, expires_at, created_by
  )
  values (v_offer_id, p_token_hash, p_expires_at, v_actor);

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type,
    from_status, to_status, safe_metadata
  )
  values (
    p_application_id, v_actor, 'staff', 'offer_issued',
    v_application.status, 'offer_pending',
    jsonb_build_object('offer_id', v_offer_id, 'version', v_version, 'reservation_id', v_reservation_id, 'expires_at', p_expires_at)
  );

  return jsonb_build_object(
    'offer_id', v_offer_id,
    'reservation_id', v_reservation_id,
    'version', v_version,
    'expires_at', p_expires_at
  );
end;
$function$;
revoke all on function public.create_and_issue_application_offer(uuid, numeric, numeric, jsonb, text, date, date, text, timestamptz, text) from public, anon;
grant execute on function public.create_and_issue_application_offer(uuid, numeric, numeric, jsonb, text, date, date, text, timestamptz, text) to authenticated;


create or replace function public.list_application_offer_metadata(p_application_id uuid)
returns table (
  offer_id uuid,
  version integer,
  status text,
  issued_at timestamptz,
  expires_at timestamptz,
  accepted_at timestamptz,
  declined_at timestamptz,
  supersedes_offer_id uuid,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog
as $function$
begin
  if private.current_bower_user_id() is null
     or not private.has_application_permission(p_application_id, 'manage_offers') then
    raise exception 'application_offer_permission_denied' using errcode = '42501';
  end if;

  return query
  select o.id, o.version, o.status, o.issued_at, o.expires_at,
         o.accepted_at, o.declined_at, o.supersedes_offer_id, o.created_at
    from public.application_offers o
   where o.application_id = p_application_id
   order by o.version desc;
end;
$function$;
revoke all on function public.list_application_offer_metadata(uuid) from public, anon;
grant execute on function public.list_application_offer_metadata(uuid) to authenticated;


create or replace function public.get_application_offer_public_details(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_offer public.application_offers%rowtype;
  v_application_reference text;
  v_property_name text;
  v_property_address text;
  v_property_city text;
  v_property_county text;
  v_property_country text;
  v_unit_code text;
  v_unit_name text;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then
    return jsonb_build_object('ok', false);
  end if;

  perform 1
    from public.application_offer_response_tokens t
   where t.token_hash = p_token_hash
     and t.revoked_at is null
     and t.used_at is null
     and t.attempt_count < 5
     and t.expires_at > now()
   for update;
  if not found then
    return jsonb_build_object('ok', false);
  end if;

  select o.* into v_offer
    from public.application_offer_response_tokens t
    join public.application_offers o on o.id = t.offer_id
    join public.rental_applications a on a.id = o.application_id
   where t.token_hash = p_token_hash
     and t.revoked_at is null and t.used_at is null
     and t.expires_at > now()
     and o.status = 'issued' and o.expires_at > now()
     and a.status = 'offer_pending';

  if not found then
    return jsonb_build_object('ok', false);
  end if;

  select a.application_reference, p.name, p.address, p.city, p.county, p.country,
         u.unit_code, u.name
    into v_application_reference, v_property_name, v_property_address,
         v_property_city, v_property_county, v_property_country, v_unit_code, v_unit_name
    from public.rental_applications a
    join public.properties p on p.id = a.property_id
    left join public.property_units u on u.id = a.unit_id
   where a.id = v_offer.application_id;

  return jsonb_build_object(
    'ok', true,
    'offer_id', v_offer.id,
    'application_reference', v_application_reference,
    'property', jsonb_build_object(
      'name', v_property_name, 'address', v_property_address,
      'city', v_property_city, 'county', v_property_county, 'country', v_property_country
    ),
    'unit', jsonb_build_object('unit_code', v_unit_code, 'name', v_unit_name),
    'rent_amount', v_offer.rent_amount,
    'deposit_amount', v_offer.deposit_amount,
    'other_fees', v_offer.other_fees,
    'currency', v_offer.currency,
    'lease_start_date', v_offer.lease_start_date,
    'lease_end_date', v_offer.lease_end_date,
    'expires_at', v_offer.expires_at,
    'terms_ciphertext', v_offer.terms_ciphertext
  );
end;
$function$;
revoke all on function public.get_application_offer_public_details(text) from public, anon, authenticated;
grant execute on function public.get_application_offer_public_details(text) to service_role;


create or replace function public.respond_to_application_offer(
  p_token_hash text,
  p_decision text,
  p_acceptance_consent_version text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_token public.application_offer_response_tokens%rowtype;
  v_offer public.application_offers%rowtype;
  v_application public.rental_applications%rowtype;
  v_next_status text;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_decision not in ('accept','decline') then
    raise exception 'application_offer_response_invalid' using errcode = '22023';
  end if;
  if p_decision = 'accept' and (
    p_acceptance_consent_version is null
    or p_acceptance_consent_version !~ '^[A-Za-z0-9._-]{1,80}$'
  ) then
    raise exception 'offer_acceptance_consent_version_required' using errcode = '22023';
  end if;

  select * into v_token
    from public.application_offer_response_tokens
   where token_hash = p_token_hash
   for update;
  if not found or v_token.revoked_at is not null or v_token.used_at is not null
     or v_token.attempt_count >= 5 then
    return jsonb_build_object('ok', false);
  end if;

  select * into v_offer
    from public.application_offers
   where id = v_token.offer_id
   for update;
  if not found then
    update public.application_offer_response_tokens
       set revoked_at = now(), attempt_count = least(attempt_count + 1, 5), last_attempt_at = now()
     where id = v_token.id;
    return jsonb_build_object('ok', false);
  end if;

  select * into v_application
    from public.rental_applications
   where id = v_offer.application_id
   for update;
  if not found or v_offer.status <> 'issued' or v_application.status <> 'offer_pending' then
    update public.application_offer_response_tokens
       set revoked_at = now(), attempt_count = least(attempt_count + 1, 5), last_attempt_at = now()
     where id = v_token.id;
    return jsonb_build_object('ok', false);
  end if;

  if v_token.expires_at <= now() or v_offer.expires_at <= now() then
    update public.application_offer_response_tokens set revoked_at = now() where id = v_token.id;
    update public.application_offers
       set status = 'expired', updated_at = now()
     where id = v_offer.id;
    update public.rental_applications
       set status = 'expired', decided_at = now(), decision_reason_code = 'offer_expired', updated_at = now()
     where id = v_application.id;
    update public.unit_reservations
       set status = 'expired', released_at = now()
     where offer_id = v_offer.id and status = 'held';
    insert into public.application_events (
      application_id, actor_type, event_type, from_status, to_status, reason_code, safe_metadata
    )
    values (
      v_application.id, 'system', 'offer_expired', 'offer_pending', 'expired', 'offer_expired',
      jsonb_build_object('offer_id', v_offer.id)
    );
    return jsonb_build_object('ok', false, 'expired', true);
  end if;

  if p_decision = 'accept' then
    update public.application_offers
       set status = 'accepted',
           accepted_at = now(),
           applicant_consent_version = p_acceptance_consent_version,
           updated_at = now()
     where id = v_offer.id;
    update public.rental_applications
       set status = 'offer_accepted', decided_at = now(), decision_reason_code = null, updated_at = now()
     where id = v_application.id;
    update public.unit_reservations
       set expires_at = greatest(expires_at, now() + interval '48 hours')
     where offer_id = v_offer.id and status = 'held';
    v_next_status := 'offer_accepted';
  else
    update public.application_offers
       set status = 'declined', declined_at = now(), updated_at = now()
     where id = v_offer.id;
    update public.rental_applications
       set status = 'offer_declined', decided_at = now(), decision_reason_code = 'applicant_declined', updated_at = now()
     where id = v_application.id;
    update public.unit_reservations
       set status = 'released', released_at = now()
     where offer_id = v_offer.id and status = 'held';
    v_next_status := 'offer_declined';
  end if;

  update public.application_offer_response_tokens
     set used_at = now(), last_attempt_at = now()
   where id = v_token.id;

  insert into public.application_events (
    application_id, actor_type, event_type, from_status, to_status, safe_metadata
  )
  values (
    v_application.id, 'applicant', 'offer_' || p_decision,
    'offer_pending', v_next_status,
    jsonb_build_object('offer_id', v_offer.id, 'version', v_offer.version)
  );

  return jsonb_build_object('ok', true, 'status', v_next_status);
end;
$function$;
revoke all on function public.respond_to_application_offer(text, text, text) from public, anon, authenticated;
grant execute on function public.respond_to_application_offer(text, text, text) to service_role;


create or replace function public.expire_stale_application_offers()
returns integer
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_offer public.application_offers%rowtype;
  v_count integer := 0;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  for v_offer in
    select * from public.application_offers
     where status = 'issued' and expires_at <= now()
     order by expires_at
     for update skip locked
  loop
    update public.application_offers
       set status = 'expired', updated_at = now()
     where id = v_offer.id;
    update public.rental_applications
       set status = 'expired', decided_at = now(), decision_reason_code = 'offer_expired', updated_at = now()
     where id = v_offer.application_id and status = 'offer_pending';
    update public.unit_reservations
       set status = 'expired', released_at = now()
     where offer_id = v_offer.id and status = 'held';
    update public.application_offer_response_tokens
       set revoked_at = coalesce(revoked_at, now())
     where offer_id = v_offer.id and used_at is null;
    insert into public.application_events (
      application_id, actor_type, event_type, from_status, to_status, reason_code, safe_metadata
    )
    values (
      v_offer.application_id, 'system', 'offer_expired', 'offer_pending', 'expired', 'offer_expired',
      jsonb_build_object('offer_id', v_offer.id)
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$function$;
revoke all on function public.expire_stale_application_offers() from public, anon, authenticated;
grant execute on function public.expire_stale_application_offers() to service_role;

notify pgrst, 'reload schema';
