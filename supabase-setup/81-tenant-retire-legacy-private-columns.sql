-- 81-tenant-retire-legacy-private-columns.sql
-- Destructive cleanup, only after migrations 63-80, successful dry-run and apply
-- of both PII backfills, and a complete code/SQL consumer audit. This migration
-- repeats migration 71's preflight before dropping any legacy source columns.

-- Fail closed if the encryption/backfill prerequisites were skipped. This
-- preflight is repeated here immediately before destructive retirement.
do $migration81$
declare
  v_envelope_pattern constant text :=
    '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$';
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
  -- All PII columns in the application encryption plan must be encrypted,
  -- and every searchable field must have its matching blind index.
  if exists (
    select 1 from public.tenants t
    where
      (nullif(btrim(coalesce(t.full_name,'')), '') is not null and t.full_name !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(t.first_name,'')), '') is not null and t.first_name !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(t.last_name,'')), '') is not null and t.last_name !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(t.email,'')), '') is not null and (t.email !~ v_envelope_pattern or nullif(t.email_blind_index,'') is null))
      or (nullif(btrim(coalesce(t.phone,'')), '') is not null and (t.phone !~ v_envelope_pattern or nullif(t.phone_blind_index,'') is null))
      or (nullif(btrim(coalesce(t.national_id,'')), '') is not null and t.national_id !~ v_envelope_pattern)
  ) then
    raise exception 'Tenant name/contact PII is not fully encrypted or its blind index is missing';
  end if;

  if exists (
    select 1 from public.user_profiles p
    where
      (nullif(btrim(coalesce(p.full_name,'')), '') is not null and p.full_name !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(p.phone,'')), '') is not null and
          (p.phone !~ v_envelope_pattern or nullif(p.phone_blind_index,'') is null))
  ) then
    raise exception 'User profile PII is not fully encrypted or its phone blind index is missing';
  end if;

  if exists (
    select 1 from public.c2b_transactions c
    where
      (nullif(btrim(coalesce(c.msisdn,'')), '') is not null and
        (c.msisdn !~ v_envelope_pattern or nullif(c.msisdn_blind_index,'') is null))
      or (nullif(btrim(coalesce(c.first_name,'')), '') is not null and c.first_name !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(c.middle_name,'')), '') is not null and c.middle_name !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(c.last_name,'')), '') is not null and c.last_name !~ v_envelope_pattern)
      or (c.raw is not null and jsonb_typeof(c.raw) <> 'object')
      or (coalesce(c.raw, '{}'::jsonb) ?| array['MSISDN','FirstName','MiddleName','LastName'])
  ) then
    raise exception 'C2B payer PII remains plaintext, unindexed or present in the raw provider payload';
  end if;

  if exists (
    select 1 from public.mpesa_transactions m
    where
      (nullif(btrim(coalesce(m.phone,'')), '') is not null and
        (m.phone !~ v_envelope_pattern or nullif(m.phone_blind_index,'') is null))
      or (m.raw_response is not null and jsonb_typeof(m.raw_response) <> 'object')
      or (m.raw_callback is not null and jsonb_typeof(m.raw_callback) <> 'object')
      or exists (
        select 1 from jsonb_object_keys(case when jsonb_typeof(m.raw_response) = 'object' then m.raw_response else '{}'::jsonb end) as keys(key)
        where key not in ('ResponseCode','ResponseDescription','CustomerMessage','MerchantRequestID','CheckoutRequestID','ResultCode','ResultDesc')
      )
      or exists (
        select 1 from jsonb_object_keys(case when jsonb_typeof(m.raw_callback) = 'object' then m.raw_callback else '{}'::jsonb end) as keys(key)
        where key not in ('ResultCode','ResultDesc','Amount','MpesaReceiptNumber','TransactionDate')
      )
  ) then
    raise exception 'STK payer PII remains plaintext or in a raw provider payload';
  end if;

  if exists (
    select 1 from public.documents d
    where nullif(btrim(coalesce(d.name,'')), '') is not null and d.name !~ v_envelope_pattern
  ) then
    raise exception 'Document names remain plaintext or have an invalid encrypted envelope';
  end if;



  if exists (
    select 1 from public.tenants t
    where nullif(btrim(coalesce(t.notes, '')), '') is not null
      and t.notes !~ v_envelope_pattern
  ) then
    raise exception 'Tenant internal notes still contain plaintext personal data';
  end if;


  if exists (
    select 1 from public.tenant_households h
    where
      (nullif(btrim(coalesce(h.household_name,'')), '') is not null and h.household_name !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(h.notes,'')), '') is not null and h.notes !~ v_envelope_pattern)
  ) then
    raise exception 'Household name or notes still contain plaintext personal data';
  end if;

  if exists (
    select 1 from public.household_members m
    where
      (nullif(btrim(coalesce(m.full_name,'')), '') is not null and m.full_name !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(m.email,'')), '') is not null and m.email !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(m.phone,'')), '') is not null and m.phone !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(m.relationship,'')), '') is not null and m.relationship !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(m.notes,'')), '') is not null and m.notes !~ v_envelope_pattern)
  ) then
    raise exception 'Household member personal data remains plaintext';
  end if;

  if exists (
    select 1 from public.notes n
    where
      (nullif(btrim(coalesce(n.title,'')), '') is not null and n.title !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(n.content,'')), '') is not null and n.content !~ v_envelope_pattern)
  ) then
    raise exception 'Note title/content still contains plaintext personal data';
  end if;

  if exists (
    select 1 from public.maintenance_requests m
    where
      (nullif(btrim(coalesce(m.title,'')), '') is not null and m.title !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(m.description,'')), '') is not null and m.description !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(m.contractor_name,'')), '') is not null and m.contractor_name !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(m.contractor_phone,'')), '') is not null and m.contractor_phone !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(m.notes,'')), '') is not null and m.notes !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(m.responsibility_note,'')), '') is not null and m.responsibility_note !~ v_envelope_pattern)
  ) then
    raise exception 'Maintenance personal data remains plaintext';
  end if;

  if exists (
    select 1 from public.sms_messages m
    where
      (nullif(btrim(coalesce(m.phone,'')), '') is not null and m.phone !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(m.body,'')), '') is not null and m.body !~ v_envelope_pattern)
      or (nullif(btrim(coalesce(m.error,'')), '') is not null and m.error !~ v_envelope_pattern)
  ) then
    raise exception 'SMS recipient or message content remains plaintext';
  end if;

end;
$migration81$;


-- Legacy columns are retained by migration 71; retirement is deferred to migration 81.

-- No CASCADE: any unreviewed dependent view, function or constraint must stop
-- this migration instead of being silently removed.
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
