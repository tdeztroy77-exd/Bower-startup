-- 70-tenant-private-details-encryption.sql
-- Store sensitive tenant profile details as an application-encrypted payload.
-- The Data API cannot read or write this table; only server-side service-role
-- routes may access it after checking the signed-in user's tenant permission.

create table if not exists public.tenant_private_details (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  payload_ciphertext text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tenant_private_details_company_idx
  on public.tenant_private_details (company_id)
  where company_id is not null;

alter table public.tenant_private_details enable row level security;

-- No direct PostgREST access for anon/authenticated. Encryption and permission
-- checks are performed by the Node.js API route before using the service role.
revoke all on table public.tenant_private_details from public, anon, authenticated;
grant all on table public.tenant_private_details to service_role;

create or replace function public.enforce_tenant_private_details_workspace()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
declare
  v_user_id uuid;
  v_company_id uuid;
begin
  select user_id, company_id
    into v_user_id, v_company_id
  from public.tenants
  where id = new.tenant_id;

  if not found then
    raise exception 'Tenant identity does not exist';
  end if;

  if new.user_id is distinct from v_user_id
    or new.company_id is distinct from v_company_id then
    raise exception 'Private details must retain the tenant identity workspace';
  end if;

  if tg_op = 'UPDATE' and (
    new.tenant_id is distinct from old.tenant_id
    or new.user_id is distinct from old.user_id
    or new.company_id is distinct from old.company_id
  ) then
    raise exception 'Private detail ownership and workspace cannot be reassigned';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists tenant_private_details_workspace_guard on public.tenant_private_details;
create trigger tenant_private_details_workspace_guard
before insert or update on public.tenant_private_details
for each row execute function public.enforce_tenant_private_details_workspace();

revoke all on function public.enforce_tenant_private_details_workspace() from public, anon, authenticated;

-- Government identifiers and address rows also remain server-only. Their
-- sensitive values are encrypted by the maintenance backfill before use.
alter table public.tenant_identifiers enable row level security;
alter table public.tenant_addresses enable row level security;
revoke all on table public.tenant_identifiers from public, anon, authenticated;
revoke all on table public.tenant_addresses from public, anon, authenticated;
grant all on table public.tenant_identifiers to service_role;
grant all on table public.tenant_addresses to service_role;

-- Contact values are ciphertext in storage and are only served through the
-- authenticated, permission-checked server API. Metadata actions continue
-- through narrowly scoped server-side RPC calls.
alter table public.tenant_contacts enable row level security;

-- The plaintext lookup index from migration 64 no longer supports queries once
-- contact_value is encrypted. Contact lookup is intentionally not exposed.
drop index if exists public.tenant_contacts_value_lookup_idx;
-- No blind-index lookup strategy is currently enabled for tenant identifiers.
drop index if exists public.tenant_identifiers_blind_idx;
alter table public.tenant_emergency_contacts enable row level security;

revoke all on table public.tenant_contacts from public, anon, authenticated;
revoke all on table public.tenant_emergency_contacts from public, anon, authenticated;
grant all on table public.tenant_contacts to service_role;
grant all on table public.tenant_emergency_contacts to service_role;

revoke all on function public.set_tenant_contact_primary(uuid) from public, anon, authenticated;
revoke all on function public.set_tenant_emergency_contact_primary(uuid) from public, anon, authenticated;
revoke all on function public.end_tenant_emergency_contact(uuid) from public, anon, authenticated;

grant execute on function public.set_tenant_contact_primary(uuid) to service_role;
grant execute on function public.set_tenant_emergency_contact_primary(uuid) to service_role;
grant execute on function public.end_tenant_emergency_contact(uuid) to service_role;

notify pgrst, 'reload schema';
