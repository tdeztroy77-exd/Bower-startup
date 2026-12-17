-- 71-tenant-private-details-retire-legacy-columns.sql
-- Apply ONLY after scripts/backfill-tenant-private-details.ts --apply has
-- completed successfully and its counts have been reviewed.
-- The script copies/encrypts profile data and encrypts contact values before
-- these legacy plaintext columns are removed.

alter table public.tenants
  drop column if exists national_id,
  drop column if exists legal_name,
  drop column if exists middle_name,
  drop column if exists preferred_name,
  drop column if exists date_of_birth,
  drop column if exists nationality,
  drop column if exists organisation_registration_number,
  drop column if exists organisation_registration_country,
  drop column if exists postal_address,
  drop column if exists city,
  drop column if exists county,
  drop column if exists country,
  drop column if exists emergency_contact_name,
  drop column if exists emergency_contact_phone,
  drop column if exists emergency_contact_email;

notify pgrst, 'reload schema';
