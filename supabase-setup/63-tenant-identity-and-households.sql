-- 63-tenant-identity-and-households.sql
-- Extend the existing tenant record with identity details and introduce
-- household/occupant records. This is additive: existing tenants, rent,
-- documents, portal links and occupancy triggers remain intact.

alter table public.tenants
  add column if not exists tenant_type text not null default 'individual'
    check (tenant_type in ('individual','organisation')),
  add column if not exists legal_name text,
  add column if not exists middle_name text,
  add column if not exists preferred_name text,
  add column if not exists date_of_birth date,
  add column if not exists nationality text,
  add column if not exists preferred_contact_method text
    check (preferred_contact_method is null or preferred_contact_method in ('email','phone','sms','whatsapp')),
  add column if not exists preferred_language text,
  add column if not exists postal_address text,
  add column if not exists city text,
  add column if not exists county text,
  add column if not exists country text,
  add column if not exists archived_at timestamptz;

create index if not exists tenants_preferred_name_idx
  on public.tenants (lower(preferred_name))
  where preferred_name is not null;

-- Multiple contact channels belong to the tenant identity, not the lease.
create table if not exists public.tenant_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  contact_type text not null check (contact_type in ('email','phone','whatsapp','other')),
  contact_value text not null,
  label text,
  is_primary boolean not null default false,
  is_verified boolean not null default false,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tenant_contacts_tenant_idx
  on public.tenant_contacts (tenant_id, contact_type);
create unique index if not exists tenant_contacts_one_primary_idx
  on public.tenant_contacts (tenant_id, contact_type)
  where is_primary = true;

-- Separate address records allow residential, postal and organisation
-- addresses without overwriting historical tenant information.
create table if not exists public.tenant_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  address_type text not null default 'postal'
    check (address_type in ('residential','postal','registered','business','other')),
  address_line_1 text not null,
  address_line_2 text,
  city text,
  county text,
  postal_code text,
  country text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists tenant_addresses_tenant_idx
  on public.tenant_addresses (tenant_id, address_type);

-- Store identity verification metadata separately. Actual identity numbers
-- and evidence remain protected; this table does not expose them in lists.
create table if not exists public.tenant_identifiers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  identifier_type text not null
    check (identifier_type in ('national_id','passport','alien_id','business_registration','other')),
  identifier_last4 text,
  encrypted_value text,
  blind_index text,
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified','pending','verified','rejected','expired')),
  verified_at timestamptz,
  verified_by uuid references auth.users(id) on delete set null,
  evidence_document_id uuid references public.documents(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tenant_identifiers_tenant_idx
  on public.tenant_identifiers (tenant_id);
create index if not exists tenant_identifiers_blind_idx
  on public.tenant_identifiers (blind_index)
  where blind_index is not null;

create table if not exists public.tenant_emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  full_name text not null,
  relationship text,
  phone text,
  email text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists tenant_emergency_contacts_tenant_idx
  on public.tenant_emergency_contacts (tenant_id);

create table if not exists public.tenant_households (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  property_id uuid references public.properties(id) on delete set null,
  primary_tenant_id uuid references public.tenants(id) on delete set null,
  household_name text not null,
  status text not null default 'active'
    check (status in ('active','pending','closed','archived')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tenant_households_user_idx
  on public.tenant_households (user_id, status, created_at desc);
create index if not exists tenant_households_company_idx
  on public.tenant_households (company_id, status)
  where company_id is not null;
create index if not exists tenant_households_property_idx
  on public.tenant_households (property_id);

create table if not exists public.household_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  household_id uuid not null references public.tenant_households(id) on delete cascade,
  tenant_id uuid references public.tenants(id) on delete set null,
  full_name text not null,
  email text,
  phone text,
  role text not null default 'approved_occupant'
    check (role in ('primary_leaseholder','co_tenant','approved_occupant','dependant','guarantor','emergency_contact','authorised_visitor')),
  relationship text,
  occupancy_status text not null default 'pending'
    check (occupancy_status in ('pending','approved','declined','moved_out')),
  occupancy_start date,
  occupancy_end date,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint household_member_dates_check
    check (occupancy_end is null or occupancy_start is null or occupancy_end >= occupancy_start)
);
create index if not exists household_members_household_idx
  on public.household_members (household_id, occupancy_status);
create index if not exists household_members_tenant_idx
  on public.household_members (tenant_id)
  where tenant_id is not null;

-- A tenant can be the primary contact of at most one active household.
create unique index if not exists tenant_households_primary_active_idx
  on public.tenant_households (primary_tenant_id)
  where primary_tenant_id is not null and status = 'active';

-- Initial RLS is deliberately restrictive. Only personal owners and company
-- administrators/managers can read or write these sensitive records. Migration
-- 69 later adds role- and property-service-scoped read access. No hard-delete
-- policy is created here.
do $$
declare
  t text;
begin
  foreach t in array array[
    'tenant_contacts','tenant_addresses','tenant_identifiers',
    'tenant_emergency_contacts','tenant_households','household_members'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_workspace_access', t);
    execute format('drop policy if exists %I on public.%I', t || '_workspace_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_workspace_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_workspace_update', t);

    execute format(
      'create policy %I on public.%I for select to authenticated using (
        (company_id is null and user_id = private.current_bower_user_id())
        or (company_id is not null and public.is_company_admin(company_id, private.current_bower_user_id()))
      )',
      t || '_workspace_select', t
    );

    execute format(
      'create policy %I on public.%I for insert to authenticated with check (
        user_id = private.current_bower_user_id()
        and (company_id is null or public.is_company_admin(company_id, private.current_bower_user_id()))
      )',
      t || '_workspace_insert', t
    );

    execute format(
      'create policy %I on public.%I for update to authenticated
       using (
         (company_id is null and user_id = private.current_bower_user_id())
         or (company_id is not null and public.is_company_admin(company_id, private.current_bower_user_id()))
       )
       with check (
         (company_id is null and user_id = private.current_bower_user_id())
         or (company_id is not null and public.is_company_admin(company_id, private.current_bower_user_id()))
       )',
      t || '_workspace_update', t
    );
  end loop;
end $$;

grant select, insert, update, delete on
  public.tenant_contacts,
  public.tenant_addresses,
  public.tenant_identifiers,
  public.tenant_emergency_contacts,
  public.tenant_households,
  public.household_members
to authenticated;

notify pgrst, 'reload schema';
