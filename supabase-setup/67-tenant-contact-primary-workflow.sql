-- 67-tenant-contact-primary-workflow.sql
-- Atomically maintain one primary contact per tenant and contact type.

create or replace function public.set_tenant_contact_primary(p_contact_id uuid)
returns void
language plpgsql
set search_path = pg_catalog
as $$
declare
  v_tenant_id uuid;
  v_contact_type text;
begin
  select tenant_id, contact_type
    into v_tenant_id, v_contact_type
  from public.tenant_contacts
  where id = p_contact_id
  for update;

  if v_tenant_id is null or v_contact_type is null then
    raise exception 'Tenant contact not found or unavailable';
  end if;

  update public.tenant_contacts
  set is_primary = false,
      updated_at = now()
  where tenant_id = v_tenant_id
    and contact_type = v_contact_type
    and is_primary = true
    and id <> p_contact_id;

  update public.tenant_contacts
  set is_primary = true,
      updated_at = now()
  where id = p_contact_id
    and tenant_id = v_tenant_id
    and contact_type = v_contact_type;

  if not found then
    raise exception 'Tenant contact could not be made primary';
  end if;
end;
$$;

revoke all on function public.set_tenant_contact_primary(uuid) from public;
grant execute on function public.set_tenant_contact_primary(uuid) to authenticated;

notify pgrst, 'reload schema';
