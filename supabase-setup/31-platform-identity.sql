-- 31-platform-identity.sql
-- Shared party identities and property relationships.
-- A person/organisation is recorded once; roles are contextual to each property.
create table if not exists public.platform_parties (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  party_type text not null check (party_type in ('person','organisation')),
  display_name text not null check (length(trim(display_name)) > 0),
  email text,
  phone text,
  company_id uuid references public.companies(id) on delete set null,
  linked_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists platform_parties_user_idx on public.platform_parties(user_id);
create index if not exists platform_parties_company_idx on public.platform_parties(company_id) where company_id is not null;
create unique index if not exists platform_parties_user_email_idx
  on public.platform_parties(user_id, lower(email))
  where email is not null;

create table if not exists public.property_party_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  party_id uuid not null references public.platform_parties(id) on delete restrict,
  role text not null check (role in ('owner','manager','agent','agency')),
  ownership_percentage numeric(5,2),
  management_scope text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  constraint property_party_roles_owner_share_check
    check (
      (role = 'owner' and ownership_percentage is not null and ownership_percentage > 0 and ownership_percentage <= 100)
      or (role <> 'owner' and ownership_percentage is null)
    ),
  unique(property_id, party_id, role)
);
create index if not exists property_party_roles_property_idx on public.property_party_roles(property_id);
create index if not exists property_party_roles_party_idx on public.property_party_roles(party_id);
create index if not exists property_party_roles_user_idx on public.property_party_roles(user_id);

-- Enforce ownership shares as a complete 100% at transaction commit, allowing
-- multiple owners to be inserted/updated together within one transaction.
create or replace function public.check_property_owner_shares()
returns trigger language plpgsql as $$
declare
  target_property uuid;
  owner_count integer;
  share_total numeric(7,2);
begin
  target_property := coalesce(new.property_id, old.property_id);
  select count(*), coalesce(sum(ownership_percentage),0)
    into owner_count, share_total
    from public.property_party_roles
   where property_id = target_property and role = 'owner';
  if owner_count > 0 and share_total <> 100 then
    raise exception 'Property ownership percentages must total exactly 100 (currently %)', share_total
      using errcode = '23514';
  end if;
  return null;
end $$;

drop trigger if exists property_owner_shares_constraint on public.property_party_roles;
create constraint trigger property_owner_shares_constraint
after insert or update or delete on public.property_party_roles
deferrable initially deferred
for each row execute function public.check_property_owner_shares();

alter table public.platform_parties enable row level security;
alter table public.property_party_roles enable row level security;

drop policy if exists platform_parties_owner_access on public.platform_parties;
create policy platform_parties_owner_access on public.platform_parties
for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists property_party_roles_owner_access on public.property_party_roles;
create policy property_party_roles_owner_access on public.property_party_roles
for all using (
  auth.uid() = user_id and exists (
    select 1 from public.properties p where p.id = property_id and p.user_id = auth.uid()
  )
) with check (
  auth.uid() = user_id and exists (
    select 1 from public.properties p where p.id = property_id and p.user_id = auth.uid()
  ) and exists (
    select 1 from public.platform_parties pp where pp.id = party_id and pp.user_id = auth.uid()
  )
);

grant select, insert, update, delete on public.platform_parties to authenticated;
grant select, insert, update, delete on public.property_party_roles to authenticated;

-- Emergency contact email is part of the tenant record, not a Contacts-only field.
alter table public.tenants add column if not exists emergency_contact_email text;
