-- 65-tenant-emergency-contact-history.sql
-- Support multiple emergency contacts while retaining ended contacts as history.
-- Legacy single-contact fields are backfilled once; existing rows are not deleted.

alter table public.tenant_emergency_contacts
  add column if not exists ended_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists tenant_emergency_contacts_active_idx
  on public.tenant_emergency_contacts (tenant_id, created_at desc)
  where ended_at is null;

insert into public.tenant_emergency_contacts (
  user_id, company_id, tenant_id, full_name, phone, email, is_primary
)
select
  t.user_id,
  t.company_id,
  t.id,
  coalesce(nullif(trim(t.emergency_contact_name), ''), 'Emergency contact'),
  nullif(trim(t.emergency_contact_phone), ''),
  nullif(trim(t.emergency_contact_email), ''),
  true
from public.tenants t
where (
    nullif(trim(coalesce(t.emergency_contact_name, '')), '') is not null
    or nullif(trim(coalesce(t.emergency_contact_phone, '')), '') is not null
    or nullif(trim(coalesce(t.emergency_contact_email, '')), '') is not null
  )
  and not exists (
    select 1
    from public.tenant_emergency_contacts ec
    where ec.tenant_id = t.id
  );

create or replace function public.set_tenant_emergency_contact_primary(p_contact_id uuid)
returns void
language plpgsql
set search_path = pg_catalog
as $$
declare
  v_tenant_id uuid;
begin
  select tenant_id
    into v_tenant_id
  from public.tenant_emergency_contacts
  where id = p_contact_id
    and ended_at is null;

  if v_tenant_id is null then
    raise exception 'Emergency contact not found or already ended';
  end if;

  update public.tenant_emergency_contacts
  set is_primary = false,
      updated_at = now()
  where tenant_id = v_tenant_id
    and is_primary = true
    and id <> p_contact_id;

  update public.tenant_emergency_contacts
  set is_primary = true,
      updated_at = now()
  where id = p_contact_id
    and tenant_id = v_tenant_id
    and ended_at is null;

  if not found then
    raise exception 'Emergency contact could not be made primary';
  end if;
end;
$$;

revoke all on function public.set_tenant_emergency_contact_primary(uuid) from public;
grant execute on function public.set_tenant_emergency_contact_primary(uuid) to authenticated;

notify pgrst, 'reload schema';
