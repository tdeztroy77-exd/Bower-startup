-- Bower auth policy inventory: run before/after identity migration.
-- This is read-only and intentionally reports public + Storage policies.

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
