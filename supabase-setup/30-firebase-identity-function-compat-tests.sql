-- Catalog-level checks for migration 30.
-- Run in a disposable local/test Supabase database AFTER migrations 29 and 30.
-- These checks do not create or modify application data.

do $tests$
declare
  def text;
  trigger_count integer;
begin
  if to_regprocedure('private.current_bower_user_id()') is null then
    raise exception 'Missing prerequisite: private.current_bower_user_id()';
  end if;

  if to_regprocedure('public.can_access_property(uuid)') is null
     or to_regprocedure('public.company_member_id(uuid,uuid)') is null
     or to_regprocedure('public.company_role(uuid,uuid)') is null
     or to_regprocedure('public.company_unread_counts(uuid)') is null
     or to_regprocedure('public.ensure_subscription(uuid)') is null
     or to_regprocedure('public.guard_team_member_self_update()') is null
     or to_regprocedure('public.is_company_admin(uuid,uuid)') is null
     or to_regprocedure('public.is_company_member(uuid)') is null
     or to_regprocedure('public.is_company_member(uuid,uuid)') is null then
    raise exception 'One or more expected function signatures are missing';
  end if;

  select pg_get_functiondef('public.can_access_property(uuid)'::regprocedure)
    into def;
  if def not ilike '%private.current_bower_user_id()%' then
    raise exception 'can_access_property does not use canonical identity';
  end if;

  select pg_get_functiondef('public.company_member_id(uuid,uuid)'::regprocedure)
    into def;
  if def not ilike '%current_bower_user_id()%' then
    raise exception 'company_member_id default is not identity-aware';
  end if;

  select pg_get_functiondef('public.company_role(uuid,uuid)'::regprocedure)
    into def;
  if def not ilike '%current_bower_user_id()%' then
    raise exception 'company_role default is not identity-aware';
  end if;

  if def not ilike '%p_user is distinct from private.current_bower_user_id()%' then
    raise exception 'company_role does not prevent cross-user role probing';
  end if;

  select pg_get_functiondef('public.company_member_id(uuid,uuid)'::regprocedure)
    into def;
  if def not ilike '%p_user is distinct from private.current_bower_user_id()%' then
    raise exception 'company_member_id does not prevent cross-user membership probing';
  end if;


  select pg_get_functiondef('public.company_unread_counts(uuid)'::regprocedure)
    into def;
  if def not ilike '%current_bower_user_id()%' then
    raise exception 'company_unread_counts does not use canonical identity';
  end if;

  select pg_get_functiondef('public.ensure_subscription(uuid)'::regprocedure)
    into def;
  if def not ilike '%current_bower_user_id()%'
     or def not ilike '%actor_user_id is distinct from p_user%' then
    raise exception 'ensure_subscription identity guard is missing';
  end if;

  select pg_get_functiondef('public.guard_team_member_self_update()'::regprocedure)
    into def;
  if def not ilike '%unlinked_identity_forbidden%'
     or def not ilike '%current_bower_user_id()%' then
    raise exception 'team member update trigger guard is missing';
  end if;

  select pg_get_functiondef('public.is_company_admin(uuid,uuid)'::regprocedure)
    into def;
  if def not ilike '%current_bower_user_id()%' then
    raise exception 'is_company_admin default is not identity-aware';
  end if;

  select pg_get_functiondef('public.is_company_member(uuid)'::regprocedure)
    into def;
  if def not ilike '%current_bower_user_id()%' then
    raise exception 'one-argument is_company_member is not identity-aware';
  end if;

  select pg_get_functiondef('public.is_company_member(uuid,uuid)'::regprocedure)
    into def;
  if def not ilike '%current_bower_user_id()%' then
    raise exception 'two-argument is_company_member default is not identity-aware';
  end if;

  select count(*)
    into trigger_count
  from pg_trigger t
  join pg_class c on c.oid=t.tgrelid
  join pg_namespace n on n.oid=c.relnamespace
  join pg_proc p on p.oid=t.tgfoid
  where not t.tgisinternal
    and n.nspname='public'
    and c.relname='team_members'
    and p.proname='guard_team_member_self_update';

  if trigger_count < 1 then
    raise exception 'Expected team_members guard trigger is not attached';
  end if;

  if has_function_privilege('anon', 'public.guard_team_member_self_update()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.guard_team_member_self_update()', 'EXECUTE') then
    raise exception 'Trigger-only team member guard remains directly executable';
  end if;

  if has_function_privilege('anon', 'public.sync_landlord_channel()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.sync_landlord_channel()', 'EXECUTE') then
    raise exception 'Trigger-only landlord channel function remains directly executable';
  end if;

  select count(*)
    into trigger_count
  from pg_trigger t
  join pg_class c on c.oid=t.tgrelid
  join pg_namespace n on n.oid=c.relnamespace
  join pg_proc p on p.oid=t.tgfoid
  where not t.tgisinternal
    and n.nspname='public'
    and c.relname='managed_landlords'
    and p.proname='sync_landlord_channel';

  if trigger_count < 1 then
    raise exception 'Expected managed_landlords channel trigger is not attached';
  end if;


end;
$tests$;

select 'firebase_identity_function_catalog_checks_passed' as result;
