-- Bower Firebase RLS policy migration catalog checks
-- Run only in an isolated disposable database after migration 31.
-- These are catalog checks, not substitutes for JWT/RLS behavior tests.

do $tests$
declare
  v_public_total integer;
  v_storage_total integer;
  v_public_helper integer;
  v_storage_helper integer;
  v_remaining_uid integer;
begin
  select count(*) into v_public_total
  from pg_policies where schemaname = 'public';

  select count(*) into v_storage_total
  from pg_policies where schemaname = 'storage';

  select count(*) into v_public_helper
  from pg_policies
  where schemaname = 'public'
    and (qual ilike '%private.current_bower_user_id%'
      or with_check ilike '%private.current_bower_user_id%');

  select count(*) into v_storage_helper
  from pg_policies
  where schemaname = 'storage'
    and (qual ilike '%private.current_bower_user_id%'
      or with_check ilike '%private.current_bower_user_id%');

  select count(*) into v_remaining_uid
  from pg_policies
  where schemaname in ('public','storage')
    and (qual ilike '%auth.uid%' or with_check ilike '%auth.uid%');

  if v_public_total <> 124 then
    raise exception 'Expected 124 public policies, found %', v_public_total;
  end if;
  if v_storage_total <> 8 then
    raise exception 'Expected 8 Storage policies, found %', v_storage_total;
  end if;
  if v_public_helper <> 119 then
    raise exception 'Expected 119 public policies using identity helper, found %', v_public_helper;
  end if;
  if v_storage_helper <> 7 then
    raise exception 'Expected 7 Storage policies using identity helper, found %', v_storage_helper;
  end if;
  if v_remaining_uid <> 0 then
    raise exception 'Expected no auth.uid() policy references, found %', v_remaining_uid;
  end if;
end;
$tests$;

select 'public_policy_count' as check_name, count(*) as actual, 124 as expected
from pg_policies where schemaname = 'public'
union all
select 'storage_policy_count', count(*), 8
from pg_policies where schemaname = 'storage'
union all
select 'public_identity_helper_policy_count', count(*), 119
from pg_policies
where schemaname = 'public'
  and (qual ilike '%private.current_bower_user_id%'
    or with_check ilike '%private.current_bower_user_id%')
union all
select 'storage_identity_helper_policy_count', count(*), 7
from pg_policies
where schemaname = 'storage'
  and (qual ilike '%private.current_bower_user_id%'
    or with_check ilike '%private.current_bower_user_id%');
