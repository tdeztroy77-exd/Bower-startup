-- Part 3: Applications & Tenant Onboarding foundation.
-- Additive only. This migration is authored for review and has NOT been applied.
-- It deliberately does not mutate tenants, tenant_users, portal tokens, payments,
-- M-Pesa, e-signatures, or the legacy tenant-driven unit occupancy trigger.

create table if not exists public.rental_applications (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete restrict,
  workspace_user_id uuid not null references auth.users(id) on delete restrict,
  company_id uuid references public.companies(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,
  unit_id uuid references public.property_units(id) on delete restrict,
  management_arrangement_id uuid references public.property_management_arrangements(id) on delete restrict,
  application_reference text not null unique default
    ('APP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  status text not null default 'draft'
    check (status in ('draft','submitted','in_review','information_required','screening',
      'offer_pending','offer_accepted','offer_declined','rejected','withdrawn','expired','converted')),
  source text not null default 'staff'
    check (source in ('staff','public_link','property_listing','referral','other')),
  requested_move_in_date date,
  assigned_reviewer_id uuid references public.team_members(id) on delete set null,
  submitted_at timestamptz,
  decided_at timestamptz,
  decision_reason_code text,
  expires_at timestamptz,
  converted_at timestamptz,
  converted_tenancy_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rental_applications_dates_check
    check (expires_at is null or submitted_at is null or expires_at >= submitted_at)
);

create index if not exists rental_applications_property_status_idx
  on public.rental_applications(property_id, status, created_at desc);
create index if not exists rental_applications_unit_status_idx
  on public.rental_applications(unit_id, status, created_at desc)
  where unit_id is not null;
create index if not exists rental_applications_reviewer_status_idx
  on public.rental_applications(assigned_reviewer_id, status, created_at desc)
  where assigned_reviewer_id is not null;

create table if not exists public.application_applicants (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.rental_applications(id) on delete cascade,
  applicant_role text not null default 'primary'
    check (applicant_role in ('primary','co_applicant','guarantor')),
  applicant_kind text not null default 'individual'
    check (applicant_kind in ('individual','organisation')),
  -- Application-layer AES-GCM ciphertext only. Never store applicant PII in plaintext.
  identity_payload_ciphertext text not null,
  email_blind_index text,
  phone_blind_index text,
  tenant_id uuid references public.tenants(id) on delete set null,
  linked_by uuid references auth.users(id) on delete set null,
  linked_at timestamptz,
  link_method text check (link_method is null or link_method in ('explicit_existing_identity','created_during_conversion')),
  consent_version text,
  consented_at timestamptz,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists application_applicants_one_primary_idx
  on public.application_applicants(application_id) where applicant_role = 'primary';
create index if not exists application_applicants_email_blind_idx
  on public.application_applicants(email_blind_index) where email_blind_index is not null;
create index if not exists application_applicants_phone_blind_idx
  on public.application_applicants(phone_blind_index) where phone_blind_index is not null;

create table if not exists public.application_references (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.rental_applications(id) on delete cascade,
  applicant_id uuid not null references public.application_applicants(id) on delete cascade,
  relationship text not null,
  contact_payload_ciphertext text not null,
  consent_status text not null default 'pending'
    check (consent_status in ('pending','granted','declined','withdrawn')),
  status text not null default 'not_requested'
    check (status in ('not_requested','requested','received','unable_to_contact','declined')),
  response_payload_ciphertext text,
  requested_at timestamptz,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists application_references_application_idx
  on public.application_references(application_id, status);

create table if not exists public.application_screenings (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.rental_applications(id) on delete cascade,
  applicant_id uuid not null references public.application_applicants(id) on delete cascade,
  screening_type text not null,
  method text not null default 'manual'
    check (method in ('manual','provider','document_review')),
  status text not null default 'pending'
    check (status in ('pending','in_progress','completed','unable_to_complete','cancelled')),
  result_classification text
    check (result_classification is null or result_classification in ('clear','review','not_clear','inconclusive')),
  result_payload_ciphertext text,
  consent_reference text,
  requested_by uuid references auth.users(id) on delete set null,
  requested_at timestamptz,
  completed_by uuid references auth.users(id) on delete set null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists application_screenings_application_idx
  on public.application_screenings(application_id, status);

create table if not exists public.application_documents (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.rental_applications(id) on delete cascade,
  applicant_id uuid references public.application_applicants(id) on delete set null,
  storage_bucket text not null default 'application-documents'
    check (storage_bucket = 'application-documents'),
  storage_object_path text not null,
  category text not null,
  original_filename text not null,
  mime_type text not null,
  file_size_bytes bigint not null check (file_size_bytes > 0 and file_size_bytes <= 10485760),
  review_status text not null default 'pending'
    check (review_status in ('pending','accepted','rejected','expired')),
  uploaded_by uuid references auth.users(id) on delete set null,
  uploaded_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  expires_at date,
  reviewer_note_ciphertext text,
  unique (storage_bucket, storage_object_path),
  check (storage_object_path like application_id::text || '/%')
);
create index if not exists application_documents_application_idx
  on public.application_documents(application_id, review_status);

create table if not exists public.application_offers (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.rental_applications(id) on delete cascade,
  version integer not null check (version > 0),
  status text not null default 'draft'
    check (status in ('draft','issued','accepted','declined','expired','superseded','withdrawn')),
  rent_amount numeric(14,2) not null check (rent_amount >= 0),
  deposit_amount numeric(14,2) not null default 0 check (deposit_amount >= 0),
  other_fees jsonb not null default '[]'::jsonb
    check (jsonb_typeof(other_fees) = 'array'),
  currency text not null default 'KES' check (currency ~ '^[A-Z]{3}$'),
  lease_start_date date not null,
  lease_end_date date,
  terms_ciphertext text,
  issued_by uuid references auth.users(id) on delete set null,
  issued_at timestamptz,
  expires_at timestamptz,
  accepted_at timestamptz,
  declined_at timestamptz,
  applicant_consent_version text,
  supersedes_offer_id uuid references public.application_offers(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (application_id, version),
  check (lease_end_date is null or lease_end_date >= lease_start_date)
);
create unique index if not exists application_offers_one_current_idx
  on public.application_offers(application_id)
  where status in ('issued','accepted');
create index if not exists application_offers_expiry_idx
  on public.application_offers(expires_at) where status = 'issued';

create table if not exists public.application_events (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.rental_applications(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_type text not null check (actor_type in ('staff','applicant','system')),
  event_type text not null,
  from_status text,
  to_status text,
  reason_code text,
  safe_metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(safe_metadata) = 'object'),
  created_at timestamptz not null default now()
);
create index if not exists application_events_timeline_idx
  on public.application_events(application_id, created_at desc, id);

create table if not exists public.application_access_grants (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.rental_applications(id) on delete cascade,
  member_id uuid not null references public.team_members(id) on delete cascade,
  permissions text[] not null default '{}'
    check (permissions <@ array['view_private_data','review_screening','manage_offers','make_decisions','convert']::text[]),
  granted_by uuid not null references auth.users(id) on delete restrict,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (application_id, member_id)
);

create table if not exists public.application_intake_tokens (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.rental_applications(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.unit_reservations (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.property_units(id) on delete restrict,
  application_id uuid not null references public.rental_applications(id) on delete cascade,
  offer_id uuid references public.application_offers(id) on delete restrict,
  status text not null default 'held'
    check (status in ('held','released','expired','converted')),
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  released_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (expires_at > starts_at)
);
-- Expiry workers must move stale holds out of 'held' before a replacement hold is created.
create unique index if not exists unit_reservations_one_held_per_unit_idx
  on public.unit_reservations(unit_id) where status = 'held';
create index if not exists unit_reservations_expiry_idx
  on public.unit_reservations(expires_at) where status = 'held';

-- Minimum conversion seam. No trigger here changes property_units.status.
create table if not exists public.tenancies (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null unique references public.rental_applications(id) on delete restrict,
  accepted_offer_id uuid not null unique references public.application_offers(id) on delete restrict,
  primary_tenant_id uuid not null references public.tenants(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,
  unit_id uuid references public.property_units(id) on delete restrict,
  management_arrangement_id uuid references public.property_management_arrangements(id) on delete set null,
  company_id uuid references public.companies(id) on delete restrict,
  status text not null default 'pending_activation'
    check (status in ('pending_activation','active','ended','cancelled')),
  rent_amount numeric(14,2) not null check (rent_amount >= 0),
  deposit_amount numeric(14,2) not null check (deposit_amount >= 0),
  currency text not null default 'KES' check (currency ~ '^[A-Z]{3}$'),
  lease_start_date date not null,
  lease_end_date date,
  created_by uuid not null references auth.users(id) on delete restrict,
  activated_by uuid references auth.users(id) on delete set null,
  activated_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (lease_end_date is null or lease_end_date >= lease_start_date)
);
create index if not exists tenancies_property_status_idx
  on public.tenancies(property_id, status);
create unique index if not exists tenancies_one_active_per_unit_idx
  on public.tenancies(unit_id) where status = 'active' and unit_id is not null;

create table if not exists public.tenancy_occupants (
  id uuid primary key default gen_random_uuid(),
  tenancy_id uuid not null references public.tenancies(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  occupant_role text not null
    check (occupant_role in ('primary_tenant','co_tenant','approved_occupant','dependant','authorised_visitor')),
  is_contracting_party boolean not null default false,
  created_at timestamptz not null default now(),
  unique (tenancy_id, tenant_id)
);

alter table public.rental_applications
  add constraint rental_applications_converted_tenancy_fk
  foreign key (converted_tenancy_id) references public.tenancies(id) on delete set null;

-- Validate the selected property/unit/management arrangement without choosing one implicitly.
create or replace function private.validate_rental_application_scope()
returns trigger
language plpgsql
set search_path = pg_catalog, public, private
as $function$
declare
  v_property_user_id uuid;
  v_property_company_id uuid;
  v_unit_property_id uuid;
  v_arrangement public.property_management_arrangements%rowtype;
  v_actor uuid := private.current_bower_user_id();
begin
  select p.user_id, p.company_id
    into v_property_user_id, v_property_company_id
    from public.properties p where p.id = new.property_id;
  if not found then
    raise exception 'application_property_not_found' using errcode = '23503';
  end if;

  if new.workspace_user_id <> v_property_user_id then
    raise exception 'application_workspace_must_match_property_owner' using errcode = '23514';
  end if;

  if new.unit_id is not null then
    select u.property_id into v_unit_property_id
      from public.property_units u where u.id = new.unit_id;
    if not found or v_unit_property_id <> new.property_id then
      raise exception 'application_unit_must_belong_to_property' using errcode = '23514';
    end if;
  end if;

  if new.management_arrangement_id is not null then
    select a.* into v_arrangement
      from public.property_management_arrangements a
     where a.id = new.management_arrangement_id;
    if not found
       or v_arrangement.property_id <> new.property_id
       or v_arrangement.status <> 'active'
       or v_arrangement.effective_from > current_date
       or (v_arrangement.effective_to is not null and v_arrangement.effective_to < current_date)
       or (v_arrangement.unit_id is not null and v_arrangement.unit_id is distinct from new.unit_id)
       or (cardinality(v_arrangement.service_scope) > 0 and not ('leasing' = any(v_arrangement.service_scope)))
       or new.company_id is distinct from v_arrangement.company_id then
      raise exception 'application_management_arrangement_scope_invalid' using errcode = '23514';
    end if;
    if v_actor is not null
       and coalesce(v_arrangement.assigned_member_id, v_arrangement.lead_member_id) is not null
       and coalesce(public.company_role(v_arrangement.company_id, v_actor), '') not in ('admin','manager')
       and not exists (
         select 1 from public.team_members m
          where m.id = coalesce(v_arrangement.assigned_member_id, v_arrangement.lead_member_id)
            and m.user_id = v_actor and m.status = 'active' and m.accepted_at is not null
       ) then
      raise exception 'application_management_arrangement_assignment_required' using errcode = '42501';
    end if;
  elsif new.company_id is distinct from v_property_company_id then
    raise exception 'application_company_must_match_property_or_selected_arrangement' using errcode = '23514';
  end if;

  if new.assigned_reviewer_id is not null and new.company_id is null then
    raise exception 'personal_application_cannot_assign_company_reviewer' using errcode = '23514';
  end if;

  if new.assigned_reviewer_id is not null and new.company_id is not null and not exists (
    select 1 from public.team_members m
     where m.id = new.assigned_reviewer_id
       and m.company_id = new.company_id
       and m.status = 'active'
       and m.accepted_at is not null
  ) then
    raise exception 'application_reviewer_must_be_active_company_member' using errcode = '23503';
  end if;

  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists rental_applications_scope_guard on public.rental_applications;
create trigger rental_applications_scope_guard
before insert or update of workspace_user_id, company_id, property_id, unit_id, management_arrangement_id, assigned_reviewer_id
on public.rental_applications
for each row execute function private.validate_rental_application_scope();


-- Direct authenticated clients may edit draft fields, but only trusted
-- server commands may advance lifecycle state or attach conversion results.
create or replace function private.guard_rental_application_state()
returns trigger
language plpgsql
set search_path = pg_catalog, public, private
as $function$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    if tg_op = 'INSERT' and (
      new.status <> 'draft'
      or new.converted_tenancy_id is not null
      or new.converted_at is not null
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
drop trigger if exists rental_applications_state_guard on public.rental_applications;
create trigger rental_applications_state_guard
before insert or update on public.rental_applications
for each row execute function private.guard_rental_application_state();

-- Offers can be drafted by authorized staff, but issue/accept/decline/expiry
-- state is controlled by server commands so an applicant cannot self-accept.
create or replace function private.guard_application_offer_state()
returns trigger
language plpgsql
set search_path = pg_catalog, public, private
as $function$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    if tg_op = 'INSERT' and (
      new.status <> 'draft'
      or new.issued_by is not null
      or new.issued_at is not null
      or new.accepted_at is not null
      or new.declined_at is not null
      or new.supersedes_offer_id is not null
    ) then
      raise exception 'offers_must_be_created_as_unissued_drafts' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and (
      new.status is distinct from old.status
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
drop trigger if exists application_offers_state_guard on public.application_offers;
create trigger application_offers_state_guard
before insert or update on public.application_offers
for each row execute function private.guard_application_offer_state();

-- Identity linking is a conversion operation, never a fuzzy match or a
-- client-side edit to an applicant record.
create or replace function private.guard_application_tenant_identity_link()
returns trigger
language plpgsql
set search_path = pg_catalog, public, private
as $function$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role'
     and (
       (tg_op = 'INSERT' and (
         new.tenant_id is not null
         or new.linked_by is not null
         or new.linked_at is not null
         or new.link_method is not null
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
drop trigger if exists application_applicants_identity_link_guard on public.application_applicants;
create trigger application_applicants_identity_link_guard
before insert or update on public.application_applicants
for each row execute function private.guard_application_tenant_identity_link();

-- Application-level access helpers. They supplement, rather than replace,
-- the existing Bower property-service and company-role helpers.
create or replace function private.can_access_rental_application(target_application_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select exists (
    select 1
      from public.rental_applications a
      join public.properties p on p.id = a.property_id
      left join public.property_management_arrangements ma on ma.id = a.management_arrangement_id
     where a.id = target_application_id
       and private.current_bower_user_id() is not null
       and private.can_access_property_service(a.property_id, a.unit_id, array['leasing']::text[])
       and (
         p.user_id = private.current_bower_user_id()
         or a.company_id is null
         or public.company_role(a.company_id, private.current_bower_user_id()) in ('admin','manager')
         or coalesce(ma.assigned_member_id, ma.lead_member_id) is null
         or exists (
           select 1 from public.team_members tm
            where tm.id = coalesce(ma.assigned_member_id, ma.lead_member_id)
              and tm.user_id = private.current_bower_user_id()
              and tm.status = 'active' and tm.accepted_at is not null
         )
       )
  );
$function$;

create or replace function private.can_manage_rental_application(target_application_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select exists (
    select 1
      from public.rental_applications a
      join public.properties p on p.id = a.property_id
      left join public.property_management_arrangements ma on ma.id = a.management_arrangement_id
     where a.id = target_application_id
       and private.current_bower_user_id() is not null
       and private.can_manage_property_service(a.property_id, a.unit_id, array['leasing']::text[])
       and (
         p.user_id = private.current_bower_user_id()
         or a.company_id is null
         or public.company_role(a.company_id, private.current_bower_user_id()) in ('admin','manager')
         or coalesce(ma.assigned_member_id, ma.lead_member_id) is null
         or exists (
           select 1 from public.team_members tm
            where tm.id = coalesce(ma.assigned_member_id, ma.lead_member_id)
              and tm.user_id = private.current_bower_user_id()
              and tm.status = 'active' and tm.accepted_at is not null
         )
       )
  );
$function$;

create or replace function private.has_application_permission(
  target_application_id uuid,
  required_permission text
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select exists (
    select 1
      from public.rental_applications a
      join public.properties p on p.id = a.property_id
     where a.id = target_application_id
       and private.current_bower_user_id() is not null
       and private.can_manage_rental_application(a.id)
       and (
         p.user_id = private.current_bower_user_id()
         or public.company_role(a.company_id, private.current_bower_user_id()) in ('admin','manager')
         or exists (
           select 1
             from public.application_access_grants g
             join public.team_members tm on tm.id = g.member_id
            where g.application_id = a.id
              and g.revoked_at is null
              and required_permission = any(g.permissions)
              and tm.user_id = private.current_bower_user_id()
              and tm.status = 'active'
              and tm.accepted_at is not null
         )
       )
  );
$function$;

create or replace function private.guard_application_access_grant()
returns trigger
language plpgsql
set search_path = pg_catalog, public, private
as $function$
declare
  v_company_id uuid;
begin
  select company_id into v_company_id
    from public.rental_applications where id = new.application_id;
  if v_company_id is null or not exists (
    select 1 from public.team_members m
     where m.id = new.member_id and m.company_id = v_company_id
       and m.status = 'active' and m.accepted_at is not null
  ) then
    raise exception 'application_grant_member_workspace_mismatch' using errcode = '23514';
  end if;
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role'
     and not private.can_manage_rental_application(new.application_id) then
    raise exception 'application_grant_not_authorised' using errcode = '42501';
  end if;
  return new;
end;
$function$;

drop trigger if exists application_access_grant_scope_guard on public.application_access_grants;
create trigger application_access_grant_scope_guard
before insert or update on public.application_access_grants
for each row execute function private.guard_application_access_grant();

create or replace function private.guard_unit_reservation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_unit_status text;
  v_application_unit_id uuid;
  v_application_status text;
  v_offer_application_id uuid;
  v_offer_status text;
  v_offer_expires_at timestamptz;
begin
  -- Release/expiry/conversion updates must remain possible even after the
  -- unit becomes occupied or inactive. Only a new/live hold needs revalidation.
  if new.status <> 'held' then
    return new;
  end if;

  -- Serialize competing holds on the same unit.
  select status into v_unit_status
    from public.property_units where id = new.unit_id for update;
  if not found or v_unit_status <> 'vacant' then
    raise exception 'unit_not_available_for_reservation' using errcode = '23514';
  end if;

  update public.unit_reservations
     set status = 'expired', released_at = now()
   where unit_id = new.unit_id and status = 'held'
     and expires_at <= now() and id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid);

  select unit_id, status into v_application_unit_id, v_application_status
    from public.rental_applications where id = new.application_id;
  if not found or v_application_unit_id is distinct from new.unit_id then
    raise exception 'reservation_application_unit_mismatch' using errcode = '23514';
  end if;
  if v_application_status not in ('offer_pending','offer_accepted') then
    raise exception 'reservation_requires_current_offer_stage' using errcode = '23514';
  end if;

  if new.offer_id is not null then
    select application_id, status, expires_at
      into v_offer_application_id, v_offer_status, v_offer_expires_at
      from public.application_offers where id = new.offer_id;
    if not found or v_offer_application_id <> new.application_id
       or v_offer_status not in ('issued','accepted')
       or (v_offer_expires_at is not null and v_offer_expires_at <= now()) then
      raise exception 'reservation_offer_application_mismatch_or_expired' using errcode = '23514';
    end if;
  else
    raise exception 'reservation_requires_offer' using errcode = '23514';
  end if;
  return new;
end;
$function$;

drop trigger if exists unit_reservations_integrity_guard on public.unit_reservations;
create trigger unit_reservations_integrity_guard
before insert or update of unit_id, application_id, offer_id, status, expires_at
on public.unit_reservations
for each row execute function private.guard_unit_reservation();

create or replace function private.reject_application_event_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  raise exception 'application_events_are_append_only' using errcode = '42501';
end;
$function$;
drop trigger if exists application_events_immutable on public.application_events;
create trigger application_events_immutable
before update or delete on public.application_events
for each row execute function private.reject_application_event_mutation();

-- RLS: staff-only data tables. Applicant token endpoints use server-side
-- service-role access after token-hash, expiry, revocation and rate-limit checks.
alter table public.rental_applications enable row level security;
alter table public.application_applicants enable row level security;
alter table public.application_references enable row level security;
alter table public.application_screenings enable row level security;
alter table public.application_documents enable row level security;
alter table public.application_offers enable row level security;
alter table public.application_events enable row level security;
alter table public.application_access_grants enable row level security;
alter table public.application_intake_tokens enable row level security;
alter table public.unit_reservations enable row level security;
alter table public.tenancies enable row level security;
alter table public.tenancy_occupants enable row level security;

create policy rental_applications_read on public.rental_applications
  for select to authenticated using (private.can_access_rental_application(id));
create policy rental_applications_create on public.rental_applications
  for insert to authenticated with check (
    created_by = private.current_bower_user_id()
    and private.can_manage_property_service(property_id, unit_id, array['leasing']::text[])
  );
create policy rental_applications_update on public.rental_applications
  for update to authenticated
  using (private.can_manage_rental_application(id))
  with check (private.can_manage_rental_application(id));

create policy application_applicants_read_private on public.application_applicants
  for select to authenticated using (private.has_application_permission(application_id, 'view_private_data'));
create policy application_applicants_create_private on public.application_applicants
  for insert to authenticated with check (private.has_application_permission(application_id, 'view_private_data'));
create policy application_applicants_update_private on public.application_applicants
  for update to authenticated
  using (private.has_application_permission(application_id, 'view_private_data'))
  with check (private.has_application_permission(application_id, 'view_private_data'));

create policy application_references_read_private on public.application_references
  for select to authenticated using (private.has_application_permission(application_id, 'view_private_data'));
create policy application_references_create_private on public.application_references
  for insert to authenticated with check (private.has_application_permission(application_id, 'view_private_data'));
create policy application_references_update_private on public.application_references
  for update to authenticated
  using (private.has_application_permission(application_id, 'view_private_data'))
  with check (private.has_application_permission(application_id, 'view_private_data'));

create policy application_screenings_read_private on public.application_screenings
  for select to authenticated using (private.has_application_permission(application_id, 'review_screening'));
create policy application_screenings_create on public.application_screenings
  for insert to authenticated with check (private.has_application_permission(application_id, 'review_screening'));
create policy application_screenings_update on public.application_screenings
  for update to authenticated
  using (private.has_application_permission(application_id, 'review_screening'))
  with check (private.has_application_permission(application_id, 'review_screening'));

create policy application_documents_read_private on public.application_documents
  for select to authenticated using (private.has_application_permission(application_id, 'view_private_data'));
create policy application_documents_create on public.application_documents
  for insert to authenticated with check (private.has_application_permission(application_id, 'view_private_data'));
create policy application_documents_update on public.application_documents
  for update to authenticated
  using (private.has_application_permission(application_id, 'view_private_data'))
  with check (private.has_application_permission(application_id, 'view_private_data'));

create policy application_offers_read on public.application_offers
  for select to authenticated using (private.can_access_rental_application(application_id));
create policy application_offers_create on public.application_offers
  for insert to authenticated with check (private.has_application_permission(application_id, 'manage_offers'));
create policy application_offers_update on public.application_offers
  for update to authenticated
  using (private.has_application_permission(application_id, 'manage_offers'))
  with check (private.has_application_permission(application_id, 'manage_offers'));

create policy application_events_read on public.application_events
  for select to authenticated using (private.can_access_rental_application(application_id));
create policy application_access_grants_read on public.application_access_grants
  for select to authenticated using (private.can_manage_rental_application(application_id));
create policy unit_reservations_read on public.unit_reservations
  for select to authenticated using (private.can_access_rental_application(application_id));
-- Reservation writes are server-only; commands lock the unit and re-check
-- offer expiry/availability in one transaction.
create policy tenancies_read on public.tenancies
  for select to authenticated using (private.can_access_rental_application(application_id));
-- Tenancy writes are server-only until Part 4's activation command is implemented.

create policy tenancy_occupants_read on public.tenancy_occupants
  for select to authenticated using (
    exists (select 1 from public.tenancies t where t.id = tenancy_id
      and private.can_access_rental_application(t.application_id))
  );
-- Occupant links are server-only until the tenant/household identity seam is complete.


-- Dedicated private evidence bucket. Object paths are
-- <application-uuid>/<random-object-name>; no public URLs are persisted.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'application-documents',
  'application-documents',
  false,
  10485760,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png',
    'image/webp'
  ]::text[]
)
on conflict (id) do nothing;

create policy application_documents_object_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'application-documents'
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}
revoke all on public.application_intake_tokens from anon, authenticated;
grant all on public.application_intake_tokens to service_role;

-- Explicit Data API grants; RLS remains the row-level boundary.
grant select, insert, update on public.rental_applications to authenticated;
grant select, insert, update on public.application_applicants to authenticated;
grant select, insert, update, delete on public.application_references to authenticated;
grant select, insert, update, delete on public.application_screenings to authenticated;
grant select, insert, update, delete on public.application_documents to authenticated;
grant select, insert, update, delete on public.application_offers to authenticated;
grant select on public.application_events to authenticated;
grant select on public.application_access_grants to authenticated;
grant select on public.unit_reservations to authenticated;
grant select on public.tenancies, public.tenancy_occupants to authenticated;

grant all on public.rental_applications, public.application_applicants,
  public.application_references, public.application_screenings, public.application_documents,
  public.application_offers, public.application_events, public.application_access_grants,
  public.unit_reservations, public.tenancies, public.tenancy_occupants
to service_role;

revoke all on function private.can_access_rental_application(uuid) from public, anon;
revoke all on function private.can_manage_rental_application(uuid) from public, anon;
revoke all on function private.has_application_permission(uuid, text) from public, anon;
grant execute on function private.can_access_rental_application(uuid) to authenticated, service_role;
grant execute on function private.can_manage_rental_application(uuid) to authenticated, service_role;
grant execute on function private.has_application_permission(uuid, text) to authenticated, service_role;

revoke all on function private.validate_rental_application_scope() from public, anon, authenticated;
revoke all on function private.guard_rental_application_state() from public, anon, authenticated;
revoke all on function private.guard_application_offer_state() from public, anon, authenticated;
revoke all on function private.guard_application_tenant_identity_link() from public, anon, authenticated;
revoke all on function private.guard_application_access_grant() from public, anon, authenticated;
revoke all on function private.guard_unit_reservation() from public, anon, authenticated;
revoke all on function private.reject_application_event_mutation() from public, anon, authenticated;

notify pgrst, 'reload schema';

    and private.has_application_permission(((storage.foldername(name))[1])::uuid, 'view_private_data')
  );

create policy application_documents_object_upload on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'application-documents'
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}
revoke all on public.application_intake_tokens from anon, authenticated;
grant all on public.application_intake_tokens to service_role;

-- Explicit Data API grants; RLS remains the row-level boundary.
grant select, insert, update on public.rental_applications to authenticated;
grant select, insert, update on public.application_applicants to authenticated;
grant select, insert, update, delete on public.application_references to authenticated;
grant select, insert, update, delete on public.application_screenings to authenticated;
grant select, insert, update, delete on public.application_documents to authenticated;
grant select, insert, update, delete on public.application_offers to authenticated;
grant select on public.application_events to authenticated;
grant select on public.application_access_grants to authenticated;
grant select, insert, update, delete on public.unit_reservations to authenticated;
grant select on public.tenancies, public.tenancy_occupants to authenticated;

grant all on public.rental_applications, public.application_applicants,
  public.application_references, public.application_screenings, public.application_documents,
  public.application_offers, public.application_events, public.application_access_grants,
  public.unit_reservations, public.tenancies, public.tenancy_occupants
to service_role;

revoke all on function private.can_access_rental_application(uuid) from public, anon;
revoke all on function private.can_manage_rental_application(uuid) from public, anon;
revoke all on function private.has_application_permission(uuid, text) from public, anon;
grant execute on function private.can_access_rental_application(uuid) to authenticated, service_role;
grant execute on function private.can_manage_rental_application(uuid) to authenticated, service_role;
grant execute on function private.has_application_permission(uuid, text) to authenticated, service_role;

revoke all on function private.validate_rental_application_scope() from public, anon, authenticated;
revoke all on function private.guard_application_access_grant() from public, anon, authenticated;
revoke all on function private.guard_unit_reservation() from public, anon, authenticated;
revoke all on function private.reject_application_event_mutation() from public, anon, authenticated;

notify pgrst, 'reload schema';

    and private.has_application_permission(((storage.foldername(name))[1])::uuid, 'view_private_data')
  );

-- Intake tokens have no authenticated or anonymous policies. Only the
-- server-side service role may create, validate, revoke or consume them.
revoke all on public.application_intake_tokens from anon, authenticated;
grant all on public.application_intake_tokens to service_role;

-- Explicit Data API grants; RLS remains the row-level boundary.
grant select, insert, update on public.rental_applications to authenticated;
grant select, insert, update on public.application_applicants to authenticated;
grant select, insert, update, delete on public.application_references to authenticated;
grant select, insert, update, delete on public.application_screenings to authenticated;
grant select, insert, update, delete on public.application_documents to authenticated;
grant select, insert, update, delete on public.application_offers to authenticated;
grant select on public.application_events to authenticated;
grant select on public.application_access_grants to authenticated;
grant select, insert, update, delete on public.unit_reservations to authenticated;
grant select on public.tenancies, public.tenancy_occupants to authenticated;

grant all on public.rental_applications, public.application_applicants,
  public.application_references, public.application_screenings, public.application_documents,
  public.application_offers, public.application_events, public.application_access_grants,
  public.unit_reservations, public.tenancies, public.tenancy_occupants
to service_role;

revoke all on function private.can_access_rental_application(uuid) from public, anon;
revoke all on function private.can_manage_rental_application(uuid) from public, anon;
revoke all on function private.has_application_permission(uuid, text) from public, anon;
grant execute on function private.can_access_rental_application(uuid) to authenticated, service_role;
grant execute on function private.can_manage_rental_application(uuid) to authenticated, service_role;
grant execute on function private.has_application_permission(uuid, text) to authenticated, service_role;

revoke all on function private.validate_rental_application_scope() from public, anon, authenticated;
revoke all on function private.guard_application_access_grant() from public, anon, authenticated;
revoke all on function private.guard_unit_reservation() from public, anon, authenticated;
revoke all on function private.reject_application_event_mutation() from public, anon, authenticated;

notify pgrst, 'reload schema';
