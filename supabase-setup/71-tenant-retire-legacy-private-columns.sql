-- 71-tenant-private-details-retire-legacy-columns.sql
-- Apply ONLY after scripts/backfill-tenant-private-details.ts --apply has
-- completed successfully and its counts have been reviewed.
-- The script copies/encrypts profile data and encrypts contact values before
-- these legacy plaintext columns are removed.

-- Fail closed if the encryption/backfill prerequisites were skipped. This
-- preflight intentionally runs before any legacy column is removed.
do $
declare
  v_envelope_pattern constant text :=
    '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}  drop column if exists national_id,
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
;
begin
  if to_regclass('public.tenant_private_details') is null
     or to_regclass('public.tenant_identifiers') is null
     or to_regclass('public.tenant_emergency_contacts') is null
     or to_regclass('public.tenant_contacts') is null
     or to_regclass('public.tenant_addresses') is null then
    raise exception 'Tenant private-data migrations 63 and 70 must be applied before migration 71';
  end if;

  -- Every legacy emergency contact must have been copied by migration 65.
  if exists (
    select 1
    from public.tenants t
    where (
      nullif(btrim(coalesce(to_jsonb(t)->>'emergency_contact_name','')), '') is not null
      or nullif(btrim(coalesce(to_jsonb(t)->>'emergency_contact_phone','')), '') is not null
      or nullif(btrim(coalesce(to_jsonb(t)->>'emergency_contact_email','')), '') is not null
    )
    and not exists (
      select 1 from public.tenant_emergency_contacts ec where ec.tenant_id = t.id
    )
  ) then
    raise exception 'Legacy emergency contacts have not all been copied. Apply migration 65 and verify its results before migration 71';
  end if;

  -- Sensitive child-table values must all be valid application ciphertext.
  if exists (
    select 1 from public.tenant_emergency_contacts ec
    where nullif(btrim(ec.full_name), '') is null
       or ec.full_name !~ v_envelope_pattern
       or (nullif(btrim(coalesce(ec.phone,'')), '') is not null and ec.phone !~ v_envelope_pattern)
       or (nullif(btrim(coalesce(ec.email,'')), '') is not null and ec.email !~ v_envelope_pattern)
  ) then
    raise exception 'Emergency-contact values remain plaintext or have an invalid encrypted envelope';
  end if;

  if exists (
    select 1 from public.tenant_contacts c
    where nullif(btrim(coalesce(c.contact_value,'')), '') is not null
      and c.contact_value !~ v_envelope_pattern
  ) then
    raise exception 'Tenant contact values remain plaintext or have an invalid encrypted envelope';
  end if;

  if exists (
    select 1 from public.tenant_addresses a
    where (nullif(btrim(coalesce(a.address_line_1,'')), '') is not null and a.address_line_1 !~ v_envelope_pattern)
       or (nullif(btrim(coalesce(a.address_line_2,'')), '') is not null and a.address_line_2 !~ v_envelope_pattern)
       or (nullif(btrim(coalesce(a.city,'')), '') is not null and a.city !~ v_envelope_pattern)
       or (nullif(btrim(coalesce(a.county,'')), '') is not null and a.county !~ v_envelope_pattern)
       or (nullif(btrim(coalesce(a.postal_code,'')), '') is not null and a.postal_code !~ v_envelope_pattern)
       or (nullif(btrim(coalesce(a.country,'')), '') is not null and a.country !~ v_envelope_pattern)
  ) then
    raise exception 'Tenant address values remain plaintext or have an invalid encrypted envelope';
  end if;

  if exists (
    select 1 from public.tenant_identifiers i
    where nullif(btrim(coalesce(i.encrypted_value,'')), '') is not null
      and i.encrypted_value !~ v_envelope_pattern
  ) then
    raise exception 'Tenant identifier values remain plaintext or have an invalid encrypted envelope';
  end if;

  if exists (
    select 1 from public.tenant_private_details d
    where d.payload_ciphertext !~ v_envelope_pattern
  ) then
    raise exception 'Tenant private profile payloads remain plaintext or have an invalid encrypted envelope';
  end if;

  -- Do not retire the legacy national ID until every non-empty value has
  -- an encrypted tenant_identifiers replacement.
  if exists (
    select 1
    from public.tenants t
    where nullif(btrim(coalesce(to_jsonb(t)->>'national_id','')), '') is not null
      and not exists (
        select 1 from public.tenant_identifiers i
        where i.tenant_id = t.id
          and i.identifier_type = 'national_id'
          and i.encrypted_value ~ v_envelope_pattern
      )
  ) then
    raise exception 'Legacy national identifiers have not all been migrated to encrypted tenant_identifiers';
  end if;

  -- A tenant with any legacy private profile field must have its encrypted
  -- payload before the source columns are dropped.
  if exists (
    select 1 from public.tenants t
    where (
      nullif(btrim(coalesce(to_jsonb(t)->>'middle_name','')), '') is not null
      or nullif(btrim(coalesce(to_jsonb(t)->>'legal_name','')), '') is not null
      or nullif(btrim(coalesce(to_jsonb(t)->>'preferred_name','')), '') is not null
      or nullif(btrim(coalesce(to_jsonb(t)->>'date_of_birth','')), '') is not null
      or nullif(btrim(coalesce(to_jsonb(t)->>'nationality','')), '') is not null
      or nullif(btrim(coalesce(to_jsonb(t)->>'organisation_registration_number','')), '') is not null
      or nullif(btrim(coalesce(to_jsonb(t)->>'organisation_registration_country','')), '') is not null
      or nullif(btrim(coalesce(to_jsonb(t)->>'postal_address','')), '') is not null
      or nullif(btrim(coalesce(to_jsonb(t)->>'city','')), '') is not null
      or nullif(btrim(coalesce(to_jsonb(t)->>'county','')), '') is not null
      or nullif(btrim(coalesce(to_jsonb(t)->>'country','')), '') is not null
    )
    and not exists (
      select 1 from public.tenant_private_details d
      where d.tenant_id = t.id
        and d.payload_ciphertext ~ v_envelope_pattern
    )
  ) then
    raise exception 'Legacy private tenant profile values have not all been migrated to tenant_private_details';
  end if;
end $;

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
