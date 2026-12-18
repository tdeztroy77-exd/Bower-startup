-- 80-tenant-application-security-reconciliation.sql
-- Apply after 63-79. Additive; does not remove legacy data.

-- Keep tenant metadata and its encrypted private payload in one transaction.
-- The API passes already-encrypted values; this function never receives PII plaintext.
create or replace function public.update_tenant_identity_profile(
  p_tenant_id uuid, p_tenant_type text, p_first_name text, p_last_name text,
  p_full_name text, p_email text, p_email_blind_index text, p_phone text,
  p_phone_blind_index text, p_private_payload_ciphertext text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_user_id uuid;
  v_company_id uuid;
  v_envelope_pattern constant text :=
    '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$';
  v_blind_index_pattern constant text := '^[A-Za-z0-9_-]{1,32}:[0-9a-f]{64}$';
begin
  if private.current_bower_user_id() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_tenant_id is null
     or p_tenant_type is null or p_tenant_type not in ('individual', 'organisation')
     or p_full_name is null or p_full_name !~ v_envelope_pattern
     or (p_first_name is not null and p_first_name !~ v_envelope_pattern)
     or (p_last_name is not null and p_last_name !~ v_envelope_pattern)
     or (p_email is not null and
         (p_email !~ v_envelope_pattern or p_email_blind_index is null or p_email_blind_index !~ v_blind_index_pattern))
     or (p_email is null and p_email_blind_index is not null)
     or (p_phone is not null and
         (p_phone !~ v_envelope_pattern or p_phone_blind_index is null or p_phone_blind_index !~ v_blind_index_pattern))
     or (p_phone is null and p_phone_blind_index is not null)
     or p_private_payload_ciphertext is null
     or p_private_payload_ciphertext !~ v_envelope_pattern then
    raise exception 'Invalid or unencrypted tenant identity payload' using errcode = '22023';
  end if;
  if not public.can_manage_tenant_identity(p_tenant_id) then
    raise exception 'Tenant identity access denied' using errcode = '42501';
  end if;

  select t.user_id, t.company_id into v_user_id, v_company_id
  from public.tenants t where t.id = p_tenant_id for update;
  if not found then raise exception 'Tenant not found' using errcode = 'P0002'; end if;

  update public.tenants
  set tenant_type = p_tenant_type, first_name = p_first_name, last_name = p_last_name,
      full_name = p_full_name, email = p_email, phone = p_phone,
      email_blind_index = p_email_blind_index, phone_blind_index = p_phone_blind_index,
      updated_at = now()
  where id = p_tenant_id;

  insert into public.tenant_private_details
    (tenant_id, user_id, company_id, payload_ciphertext, updated_at)
  values (p_tenant_id, v_user_id, v_company_id, p_private_payload_ciphertext, now())
  on conflict (tenant_id) do update
    set payload_ciphertext = excluded.payload_ciphertext, updated_at = now();
end;
$function$;

revoke all on function public.update_tenant_identity_profile(uuid, text, text, text, text, text, text, text, text, text)
  from public, anon, service_role;
grant execute on function public.update_tenant_identity_profile(uuid, text, text, text, text, text, text, text, text, text)
  to authenticated;

-- Lease notifications must not interpolate encrypted tenant identity fields.
create or replace function public.run_lease_expiry_scan()
returns integer
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  inserted integer := 0;
  rec record;
  ntype text;
  nsev text;
  ntitle text;
  nmsg text;
  nlink text;
begin
  for rec in
    select t.id as tenant_id, t.user_id, t.lease_end_date,
           p.id as property_id, p.name as property_name,
           (t.lease_end_date::date - current_date) as days_left
    from public.tenants t
    left join public.properties p on p.id = t.property_id
    where t.status = 'active'
      and t.lease_end_date is not null
      and t.lease_end_date::date <= (current_date + interval '60 days')
      and not exists (
        select 1 from public.notifications n
        where n.user_id = t.user_id
          and n.type in ('lease_expired','lease_expiring_critical','lease_expiring_warning','lease_expiring_upcoming')
          and n.metadata->>'tenant_id' = t.id::text
          and n.metadata->>'lease_end_date' = t.lease_end_date::text
      )
  loop
    if rec.days_left < 0 then
      ntype := 'lease_expired'; nsev := 'critical';
      ntitle := 'Lease expired: Tenant';
      nmsg := format('A tenant lease ended %s days ago at %s.', abs(rec.days_left), coalesce(rec.property_name, 'the property'));
    elsif rec.days_left <= 7 then
      ntype := 'lease_expiring_critical'; nsev := 'critical';
      ntitle := 'Lease expiring soon: Tenant';
      nmsg := format('A tenant lease at %s ends in %s day(s).', coalesce(rec.property_name, 'the property'), rec.days_left);
    elsif rec.days_left <= 30 then
      ntype := 'lease_expiring_warning'; nsev := 'warning';
      ntitle := format('Lease ending in %s days', rec.days_left);
      nmsg := format('A tenant lease at %s ends in %s days.', coalesce(rec.property_name, 'the property'), rec.days_left);
    else
      ntype := 'lease_expiring_upcoming'; nsev := 'info';
      ntitle := 'Lease renewing soon';
      nmsg := format('A tenant lease at %s ends in %s days.', coalesce(rec.property_name, 'the property'), rec.days_left);
    end if;
    nlink := case when rec.property_id is not null
      then format('/dashboard/properties/%s', rec.property_id)
      else '/dashboard/tenants' end;
    insert into public.notifications (user_id, type, title, message, severity, link, metadata)
    values (rec.user_id, ntype, ntitle, nmsg, nsev, nlink,
      jsonb_build_object('tenant_id', rec.tenant_id, 'property_id', rec.property_id,
        'lease_end_date', rec.lease_end_date::text, 'days_left', rec.days_left));
    inserted := inserted + 1;
  end loop;
  return inserted;
end;
$function$;

revoke all on function public.run_lease_expiry_scan() from public, anon, authenticated;
grant execute on function public.run_lease_expiry_scan() to service_role;

notify pgrst, 'reload schema';
;
  v_blind_index_pattern constant text := '^[A-Za-z0-9_-]{1,32}:[0-9a-f]{64}
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_tenant_type not in ('individual', 'organisation')
     or nullif(btrim(coalesce(p_full_name, '')), '') is null
     or nullif(btrim(coalesce(p_private_payload_ciphertext, '')), '') is null then
    raise exception 'Invalid tenant identity payload' using errcode = '22023';
  end if;
  if not public.can_manage_tenant_identity(p_tenant_id) then
    raise exception 'Tenant identity access denied' using errcode = '42501';
  end if;

  select t.user_id, t.company_id into v_user_id, v_company_id
  from public.tenants t where t.id = p_tenant_id for update;
  if not found then raise exception 'Tenant not found' using errcode = 'P0002'; end if;

  update public.tenants
  set tenant_type = p_tenant_type, first_name = p_first_name, last_name = p_last_name,
      full_name = p_full_name, email = p_email, phone = p_phone, updated_at = now()
  where id = p_tenant_id;

  insert into public.tenant_private_details
    (tenant_id, user_id, company_id, payload_ciphertext, updated_at)
  values (p_tenant_id, v_user_id, v_company_id, p_private_payload_ciphertext, now())
  on conflict (tenant_id) do update
    set payload_ciphertext = excluded.payload_ciphertext, updated_at = now();
end;
$function$;

revoke all on function public.update_tenant_identity_profile(uuid, text, text, text, text, text, text, text, text, text)
  from public, anon, service_role;
grant execute on function public.update_tenant_identity_profile(uuid, text, text, text, text, text, text, text, text, text)
  to authenticated;

-- Lease notifications must not interpolate encrypted tenant identity fields.
create or replace function public.run_lease_expiry_scan()
returns integer
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  inserted integer := 0;
  rec record;
  ntype text;
  nsev text;
  ntitle text;
  nmsg text;
  nlink text;
begin
  for rec in
    select t.id as tenant_id, t.user_id, t.lease_end_date,
           p.id as property_id, p.name as property_name,
           (t.lease_end_date::date - current_date) as days_left
    from public.tenants t
    left join public.properties p on p.id = t.property_id
    where t.status = 'active'
      and t.lease_end_date is not null
      and t.lease_end_date::date <= (current_date + interval '60 days')
      and not exists (
        select 1 from public.notifications n
        where n.user_id = t.user_id
          and n.type in ('lease_expired','lease_expiring_critical','lease_expiring_warning','lease_expiring_upcoming')
          and n.metadata->>'tenant_id' = t.id::text
          and n.metadata->>'lease_end_date' = t.lease_end_date::text
      )
  loop
    if rec.days_left < 0 then
      ntype := 'lease_expired'; nsev := 'critical';
      ntitle := 'Lease expired: Tenant';
      nmsg := format('A tenant lease ended %s days ago at %s.', abs(rec.days_left), coalesce(rec.property_name, 'the property'));
    elsif rec.days_left <= 7 then
      ntype := 'lease_expiring_critical'; nsev := 'critical';
      ntitle := 'Lease expiring soon: Tenant';
      nmsg := format('A tenant lease at %s ends in %s day(s).', coalesce(rec.property_name, 'the property'), rec.days_left);
    elsif rec.days_left <= 30 then
      ntype := 'lease_expiring_warning'; nsev := 'warning';
      ntitle := format('Lease ending in %s days', rec.days_left);
      nmsg := format('A tenant lease at %s ends in %s days.', coalesce(rec.property_name, 'the property'), rec.days_left);
    else
      ntype := 'lease_expiring_upcoming'; nsev := 'info';
      ntitle := 'Lease renewing soon';
      nmsg := format('A tenant lease at %s ends in %s days.', coalesce(rec.property_name, 'the property'), rec.days_left);
    end if;
    nlink := case when rec.property_id is not null
      then format('/dashboard/properties/%s', rec.property_id)
      else '/dashboard/tenants' end;
    insert into public.notifications (user_id, type, title, message, severity, link, metadata)
    values (rec.user_id, ntype, ntitle, nmsg, nsev, nlink,
      jsonb_build_object('tenant_id', rec.tenant_id, 'property_id', rec.property_id,
        'lease_end_date', rec.lease_end_date::text, 'days_left', rec.days_left));
    inserted := inserted + 1;
  end loop;
  return inserted;
end;
$function$;

revoke all on function public.run_lease_expiry_scan() from public, anon, authenticated;
grant execute on function public.run_lease_expiry_scan() to service_role;

notify pgrst, 'reload schema';
;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_tenant_type not in ('individual', 'organisation')
     or nullif(btrim(coalesce(p_full_name, '')), '') is null
     or nullif(btrim(coalesce(p_private_payload_ciphertext, '')), '') is null then
    raise exception 'Invalid tenant identity payload' using errcode = '22023';
  end if;
  if not public.can_manage_tenant_identity(p_tenant_id) then
    raise exception 'Tenant identity access denied' using errcode = '42501';
  end if;

  select t.user_id, t.company_id into v_user_id, v_company_id
  from public.tenants t where t.id = p_tenant_id for update;
  if not found then raise exception 'Tenant not found' using errcode = 'P0002'; end if;

  update public.tenants
  set tenant_type = p_tenant_type, first_name = p_first_name, last_name = p_last_name,
      full_name = p_full_name, email = p_email, phone = p_phone, updated_at = now()
  where id = p_tenant_id;

  insert into public.tenant_private_details
    (tenant_id, user_id, company_id, payload_ciphertext, updated_at)
  values (p_tenant_id, v_user_id, v_company_id, p_private_payload_ciphertext, now())
  on conflict (tenant_id) do update
    set payload_ciphertext = excluded.payload_ciphertext, updated_at = now();
end;
$function$;

revoke all on function public.update_tenant_identity_profile(uuid, text, text, text, text, text, text, text, text, text)
  from public, anon, service_role;
grant execute on function public.update_tenant_identity_profile(uuid, text, text, text, text, text, text, text, text, text)
  to authenticated;

-- Lease notifications must not interpolate encrypted tenant identity fields.
create or replace function public.run_lease_expiry_scan()
returns integer
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  inserted integer := 0;
  rec record;
  ntype text;
  nsev text;
  ntitle text;
  nmsg text;
  nlink text;
begin
  for rec in
    select t.id as tenant_id, t.user_id, t.lease_end_date,
           p.id as property_id, p.name as property_name,
           (t.lease_end_date::date - current_date) as days_left
    from public.tenants t
    left join public.properties p on p.id = t.property_id
    where t.status = 'active'
      and t.lease_end_date is not null
      and t.lease_end_date::date <= (current_date + interval '60 days')
      and not exists (
        select 1 from public.notifications n
        where n.user_id = t.user_id
          and n.type in ('lease_expired','lease_expiring_critical','lease_expiring_warning','lease_expiring_upcoming')
          and n.metadata->>'tenant_id' = t.id::text
          and n.metadata->>'lease_end_date' = t.lease_end_date::text
      )
  loop
    if rec.days_left < 0 then
      ntype := 'lease_expired'; nsev := 'critical';
      ntitle := 'Lease expired: Tenant';
      nmsg := format('A tenant lease ended %s days ago at %s.', abs(rec.days_left), coalesce(rec.property_name, 'the property'));
    elsif rec.days_left <= 7 then
      ntype := 'lease_expiring_critical'; nsev := 'critical';
      ntitle := 'Lease expiring soon: Tenant';
      nmsg := format('A tenant lease at %s ends in %s day(s).', coalesce(rec.property_name, 'the property'), rec.days_left);
    elsif rec.days_left <= 30 then
      ntype := 'lease_expiring_warning'; nsev := 'warning';
      ntitle := format('Lease ending in %s days', rec.days_left);
      nmsg := format('A tenant lease at %s ends in %s days.', coalesce(rec.property_name, 'the property'), rec.days_left);
    else
      ntype := 'lease_expiring_upcoming'; nsev := 'info';
      ntitle := 'Lease renewing soon';
      nmsg := format('A tenant lease at %s ends in %s days.', coalesce(rec.property_name, 'the property'), rec.days_left);
    end if;
    nlink := case when rec.property_id is not null
      then format('/dashboard/properties/%s', rec.property_id)
      else '/dashboard/tenants' end;
    insert into public.notifications (user_id, type, title, message, severity, link, metadata)
    values (rec.user_id, ntype, ntitle, nmsg, nsev, nlink,
      jsonb_build_object('tenant_id', rec.tenant_id, 'property_id', rec.property_id,
        'lease_end_date', rec.lease_end_date::text, 'days_left', rec.days_left));
    inserted := inserted + 1;
  end loop;
  return inserted;
end;
$function$;

revoke all on function public.run_lease_expiry_scan() from public, anon, authenticated;
grant execute on function public.run_lease_expiry_scan() to service_role;

notify pgrst, 'reload schema';
