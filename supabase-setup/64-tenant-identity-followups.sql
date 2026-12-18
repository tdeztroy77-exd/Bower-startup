-- 64-tenant-identity-followups.sql
-- Complete identity fields required by the tenant personal-details workspace.
-- Safe additive migration; existing tenant and household records are preserved.

alter table public.tenants
  add column if not exists emergency_contact_email text,
  add column if not exists organisation_registration_number text,
  add column if not exists organisation_registration_country text;

-- Ensure tenant contact values are indexed for directory lookups without
-- creating a globally unique constraint on personal contact details.
create index if not exists tenant_contacts_value_lookup_idx
  on public.tenant_contacts (lower(contact_value));

-- Keep one active primary emergency contact per tenant. Historical contacts
-- remain in the table and can be marked non-primary rather than deleted.
create unique index if not exists tenant_emergency_contacts_one_primary_idx
  on public.tenant_emergency_contacts (tenant_id)
  where is_primary = true;

notify pgrst, 'reload schema';

-- A household can have only one pending or approved primary leaseholder.
create unique index if not exists household_members_one_primary_leaseholder_idx
  on public.household_members (household_id)
  where role = 'primary_leaseholder'
    and occupancy_status in ('pending','approved');

