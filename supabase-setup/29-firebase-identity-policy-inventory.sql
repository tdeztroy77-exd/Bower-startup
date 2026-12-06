-- Bower auth compatibility inventory.
-- Read-only: run before and after identity migration.
-- Captures policy predicates plus database functions that still call auth.uid().

select
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check,
  (coalesce(qual, '') ilike '%auth.uid()%'
    or coalesce(with_check, '') ilike '%auth.uid()%') as references_auth_uid
from pg_policies
where schemaname in ('public', 'storage')
order by schemaname, tablename, policyname;

select
  schemaname,
  count(*) as total_policies,
  count(*) filter (
    where coalesce(qual, '') ilike '%auth.uid()%'
       or coalesce(with_check, '') ilike '%auth.uid()%'
  ) as policies_requiring_identity_compatibility
from pg_policies
where schemaname in ('public', 'storage')
group by schemaname
order by schemaname;

-- Functions (including SECURITY DEFINER functions) can still depend on auth.uid()
-- even after table policies are updated. Review each definition manually.
select
  n.nspname as schema_name,
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as arguments,
  p.prosecdef as security_definer,
  pg_get_functiondef(p.oid) as definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where p.prokind = 'f'
  and n.nspname not in ('pg_catalog', 'information_schema')
  and pg_get_functiondef(p.oid) ilike '%auth.uid()%'
order by n.nspname, p.proname, pg_get_function_identity_arguments(p.oid);
