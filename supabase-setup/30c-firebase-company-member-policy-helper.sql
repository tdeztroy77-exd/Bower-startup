-- Firebase policy helper for the legacy one-argument company membership check.
-- Applied as firebase_company_member_policy_helper_30c on 2026-12-06.
-- This is separate from migration 30 because the legacy two-argument overload
-- has a default parameter and PostgreSQL considers one-argument policy calls
-- ambiguous when recreating policies. Keep the original accepted_at semantics.

create or replace function public.is_company_member_current(
  target_company_id uuid
)
returns boolean
language sql
stable
security definer
set search_path to pg_catalog, public, private
as $function$
  select exists (
    select 1
    from public.companies c
    where c.id = target_company_id
      and c.owner_id = private.current_bower_user_id()
  )
  or exists (
    select 1
    from public.team_members tm
    where tm.company_id = target_company_id
      and tm.user_id = private.current_bower_user_id()
      and tm.status = 'active'
      and tm.accepted_at is not null
  );
$function$;

revoke all on function public.is_company_member_current(uuid) from public;
grant execute on function public.is_company_member_current(uuid)
  to anon, authenticated, service_role;
