-- 84-legal-owner-read-access.sql
-- Legal ownership grants read access to property and agreement metadata only.
-- It does not grant generic property-service access to tenants, payments,
-- expenses, private documents, maintenance administration or workspaces.

create or replace function private.can_view_legal_owner_property(target_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select exists (
    select 1
    from public.property_party_roles r
    join public.contacts c on c.id = r.contact_id
    where r.property_id = target_property_id
      and r.role = 'owner'
      and (
        c.linked_user_id = private.current_bower_user_id()
        or (
          c.company_id is not null
          and public.company_role(c.company_id, private.current_bower_user_id()) in ('admin', 'manager')
        )
      )
  );
$function$;

revoke all on function private.can_view_legal_owner_property(uuid) from public, anon;
grant execute on function private.can_view_legal_owner_property(uuid) to authenticated;

-- Let a linked owner read their own contact identity even when a manager
-- originally created the contact record. This does not expose other contacts.
drop policy if exists contacts_select_linked_owner_identity on public.contacts;
create policy contacts_select_linked_owner_identity
on public.contacts for select to authenticated
using (linked_user_id = private.current_bower_user_id());

drop policy if exists properties_select_legal_owner on public.properties;
create policy properties_select_legal_owner
on public.properties for select to authenticated
using (private.can_view_legal_owner_property(id));

drop policy if exists property_party_roles_select_legal_owner on public.property_party_roles;
create policy property_party_roles_select_legal_owner
on public.property_party_roles for select to authenticated
using (private.can_view_legal_owner_property(property_id));

drop policy if exists property_units_select_legal_owner on public.property_units;
create policy property_units_select_legal_owner
on public.property_units for select to authenticated
using (private.can_view_legal_owner_property(property_id));

drop policy if exists property_management_arrangements_select_legal_owner on public.property_management_arrangements;
create policy property_management_arrangements_select_legal_owner
on public.property_management_arrangements for select to authenticated
using (private.can_view_legal_owner_property(property_id));

-- Portfolio membership visibility is still workspace-scoped. Legal owners
-- may see or maintain links only inside a portfolio they themselves own or
-- whose company workspace they belong to.
drop policy if exists property_portfolio_properties_select_scoped on public.property_portfolio_properties;
create policy property_portfolio_properties_select_scoped
on public.property_portfolio_properties for select to authenticated
using (
  (public.can_access_property(property_id) or private.can_view_legal_owner_property(property_id))
  and exists (
    select 1 from public.property_portfolios p
    where p.id = portfolio_id
      and (
        p.created_by = private.current_bower_user_id()
        or (
          p.company_id is not null
          and public.is_company_member(p.company_id, private.current_bower_user_id())
        )
      )
  )
);

drop policy if exists property_portfolio_properties_insert_scoped on public.property_portfolio_properties;
create policy property_portfolio_properties_insert_scoped
on public.property_portfolio_properties for insert to authenticated
with check (
  added_by = private.current_bower_user_id()
  and (public.can_access_property(property_id) or private.can_view_legal_owner_property(property_id))
  and exists (
    select 1 from public.property_portfolios p
    where p.id = portfolio_id
      and (
        (p.company_id is null and p.created_by = private.current_bower_user_id())
        or (
          p.company_id is not null
          and public.company_role(p.company_id, private.current_bower_user_id()) in ('admin', 'manager')
        )
      )
  )
);

drop policy if exists property_portfolio_properties_delete_scoped on public.property_portfolio_properties;
create policy property_portfolio_properties_delete_scoped
on public.property_portfolio_properties for delete to authenticated
using (
  (public.can_access_property(property_id) or private.can_view_legal_owner_property(property_id))
  and exists (
    select 1 from public.property_portfolios p
    where p.id = portfolio_id
      and (
        (p.company_id is null and p.created_by = private.current_bower_user_id())
        or (
          p.company_id is not null
          and public.company_role(p.company_id, private.current_bower_user_id()) in ('admin', 'manager')
        )
      )
  )
);

comment on function private.can_view_legal_owner_property(uuid) is
  'Read-only legal owner relationship predicate. Deliberately separate from property service permissions.';

notify pgrst, 'reload schema';
