-- Migration 32 Firebase provisioning/revocation catalog and behavior tests.
-- Run ONLY in a disposable Supabase database after migrations 29-32.
-- The behavioral section uses one existing auth.users row and rolls back all writes.

do $catalog$
declare
  v_def text;
begin
  if to_regclass('private.firebase_identity_links') is null then
    raise exception 'Missing prerequisite: private.firebase_identity_links';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'private'
      and table_name = 'firebase_identity_links'
      and column_name = 'tokens_valid_after'
      and is_nullable = 'NO'
  ) then
    raise exception 'tokens_valid_after must exist and be NOT NULL';
  end if;

  if to_regprocedure('public.resolve_firebase_identity(text)') is null
     or to_regprocedure('public.find_bower_user_id_by_email(text)') is null
     or to_regprocedure('public.link_firebase_identity(text,uuid)') is null
     or to_regprocedure('public.set_firebase_tokens_valid_after(text,timestamp with time zone)') is null
     or to_regprocedure('private.current_bower_user_id()') is null
     or to_regprocedure('public.current_bower_user_id()') is null then
    raise exception 'One or more migration 32 functions are missing';
  end if;

  if not has_function_privilege('service_role', 'public.resolve_firebase_identity(text)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.find_bower_user_id_by_email(text)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.link_firebase_identity(text,uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.set_firebase_tokens_valid_after(text,timestamp with time zone)', 'EXECUTE') then
    raise exception 'service_role is missing a required provisioning/revocation RPC grant';
  end if;

  if has_function_privilege('anon', 'public.resolve_firebase_identity(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.resolve_firebase_identity(text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.find_bower_user_id_by_email(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.find_bower_user_id_by_email(text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.link_firebase_identity(text,uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.link_firebase_identity(text,uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.set_firebase_tokens_valid_after(text,timestamp with time zone)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.set_firebase_tokens_valid_after(text,timestamp with time zone)', 'EXECUTE') then
    raise exception 'A privileged provisioning/revocation RPC is executable by an untrusted role';
  end if;

  if has_function_privilege('anon', 'public.current_bower_user_id()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.current_bower_user_id()', 'EXECUTE') then
    raise exception 'public.current_bower_user_id() grants are incorrect';
  end if;

  select pg_get_functiondef('private.current_bower_user_id()'::regprocedure)
    into v_def;
  if v_def not ilike '%email_verified%'
     or v_def not ilike '%role%'
     or v_def not ilike '%auth_time%'
     or v_def not ilike '%tokens_valid_after%' then
    raise exception 'Firebase verification/revocation checks are missing from the identity resolver';
  end if;
end;
$catalog$;

begin;

do $setup$
declare
  v_uid text := 'firebase-migration-32-test-' || txid_current()::text;
  v_user_id uuid;
begin
  select id into v_user_id
  from auth.users
  order by created_at
  limit 1;

  if v_user_id is null then
    raise exception 'Test prerequisite missing: seed one auth.users row in the isolated test database';
  end if;

  perform set_config('bower.test_firebase_uid', v_uid, true);
  perform set_config('bower.test_user_id', v_user_id::text, true);

  insert into private.firebase_identity_links (
    firebase_uid, user_id, tokens_valid_after
  ) values (
    v_uid, v_user_id, now() + interval '1 hour'
  );

  perform set_config(
    'request.jwt.claims',
    jsonb_build_object(
      'iss', 'https://securetoken.google.com/bower-87b84',
      'aud', 'bower-87b84',
      'sub', v_uid,
      'role', 'authenticated',
      'email_verified', true,
      'auth_time', extract(epoch from now())::bigint
    )::text,
    true
  );
end;
$setup$;

set local role authenticated;

do $revocation$
declare
  v_uid text := current_setting('bower.test_firebase_uid');
  v_expected uuid := current_setting('bower.test_user_id')::uuid;
  v_actual uuid;
begin
  -- A token authenticated before the revocation cutoff must fail closed.
  if private.current_bower_user_id() is not null
     or public.current_bower_user_id() is not null then
    raise exception 'A token older than tokens_valid_after was accepted';
  end if;

  -- A verified token with a current auth_time resolves to the canonical UUID
  -- once its cutoff is moved into the past.
  reset role;
  update private.firebase_identity_links
  set tokens_valid_after = now() - interval '1 minute'
  where firebase_uid = v_uid;
  set local role authenticated;

  perform set_config(
    'request.jwt.claims',
    jsonb_build_object(
      'iss', 'https://securetoken.google.com/bower-87b84',
      'aud', 'bower-87b84',
      'sub', v_uid,
      'role', 'authenticated',
      'email_verified', true,
      'auth_time', extract(epoch from now())::bigint
    )::text,
    true
  );

  v_actual := private.current_bower_user_id();
  if v_actual is distinct from v_expected
     or public.current_bower_user_id() is distinct from v_expected then
    raise exception 'A verified, non-revoked Firebase identity did not resolve to its canonical UUID';
  end if;

  -- Email verification is a required trust condition.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object(
      'iss', 'https://securetoken.google.com/bower-87b84',
      'aud', 'bower-87b84',
      'sub', v_uid,
      'role', 'authenticated',
      'email_verified', false,
      'auth_time', extract(epoch from now())::bigint
    )::text,
    true
  );
  if private.current_bower_user_id() is not null then
    raise exception 'An unverified Firebase identity was accepted';
  end if;

  -- The Postgres authenticated role claim is also mandatory.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object(
      'iss', 'https://securetoken.google.com/bower-87b84',
      'aud', 'bower-87b84',
      'sub', v_uid,
      'role', 'anon',
      'email_verified', true,
      'auth_time', extract(epoch from now())::bigint
    )::text,
    true
  );
  if private.current_bower_user_id() is not null then
    raise exception 'A Firebase identity without role=authenticated was accepted';
  end if;
end;
$revocation$;

reset role;
rollback;

select 'firebase_migration_32_catalog_and_revocation_tests_passed' as result;
