-- 66-household-primary-leaseholder-atomic.sql
-- Keep primary leaseholder approval and household linkage in one transaction.
-- The function runs as the caller so existing row-level security remains active.

create or replace function public.set_household_primary_leaseholder(
  p_member_id uuid,
  p_status text
)
returns void
language plpgsql
set search_path = pg_catalog
as $$
declare
  v_household_id uuid;
  v_tenant_id uuid;
  v_role text;
begin
  if p_status not in ('approved', 'moved_out') then
    raise exception 'Unsupported primary leaseholder status';
  end if;

  select household_id, tenant_id, role
    into v_household_id, v_tenant_id, v_role
  from public.household_members
  where id = p_member_id
  for update;

  if v_household_id is null or v_role <> 'primary_leaseholder' or v_tenant_id is null then
    raise exception 'A primary leaseholder must be linked to a tenant identity';
  end if;

  update public.household_members
  set occupancy_status = p_status,
      approved_by = case when p_status = 'approved' then private.current_bower_user_id() else null end,
      approved_at = case when p_status = 'approved' then now() else null end,
      occupancy_start = case
        when p_status = 'approved' then coalesce(occupancy_start, current_date)
        else occupancy_start
      end,
      occupancy_end = case when p_status = 'moved_out' then current_date else null end,
      updated_at = now()
  where id = p_member_id;

  if p_status = 'approved' then
    update public.tenant_households
    set primary_tenant_id = v_tenant_id,
        updated_at = now()
    where id = v_household_id;
  else
    update public.tenant_households
    set primary_tenant_id = null,
        updated_at = now()
    where id = v_household_id
      and primary_tenant_id = v_tenant_id;
  end if;
end;
$$;

revoke all on function public.set_household_primary_leaseholder(uuid, text) from public;
grant execute on function public.set_household_primary_leaseholder(uuid, text) to authenticated;

notify pgrst, 'reload schema';
