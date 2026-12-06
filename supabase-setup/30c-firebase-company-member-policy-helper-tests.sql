-- Catalog checks for the migration 30c policy helper.
do $tests$
declare
  def text;
begin
  if to_regprocedure('public.is_company_member_current(uuid)') is null then
    raise exception 'Missing public.is_company_member_current(uuid)';
  end if;

  select pg_get_functiondef(
    'public.is_company_member_current(uuid)'::regprocedure
  ) into def;

  if def not ilike '%private.current_bower_user_id()%'
     or def not ilike '%accepted_at is not null%' then
    raise exception 'Company membership helper does not preserve canonical actor and accepted-member semantics';
  end if;

  if not has_function_privilege(
    'authenticated',
    'public.is_company_member_current(uuid)',
    'EXECUTE'
  ) then
    raise exception 'authenticated role cannot execute policy helper';
  end if;
end;
$tests$;

select 'firebase_company_member_policy_helper_checks_passed' as result;
