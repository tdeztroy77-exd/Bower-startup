-- 89-expose-property-unit-management-capability.sql
-- A safe boolean capability endpoint for the property detail UI. The
-- underlying private predicate remains the single source of truth for unit
-- management, including full-property management agreements.

begin;

create or replace function public.can_manage_property(target_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select private.can_manage_property(target_property_id);
$function$;

revoke all on function public.can_manage_property(uuid) from public, anon;
grant execute on function public.can_manage_property(uuid) to authenticated, service_role;

comment on function public.can_manage_property(uuid) is
  'Returns whether the current user may create, edit or retire units for a property, using the canonical workspace and active full-property management agreement rules.';

commit;

notify pgrst, 'reload schema';
