-- Identity bridge smoke tests.
-- Run ONLY in a disposable local/test database after applying the draft migration.
-- This script creates a temporary mapping inside a transaction and rolls it back.
-- It requires at least one existing auth.users row for the linked-UID test.

begin;

do $precondition$
begin
  if not exists (select 1 from auth.users) then
    raise exception 'Test prerequisite missing: create or seed one auth.users row in the isolated test database.';
  end if;
end;
$precondition$;

-- Insert as the test database owner before switching to authenticated.
insert into private.firebase_identity_links (firebase_uid, user_id)
select 'firebase-test-linked-' || txid_current()::text, id
from auth.users
order by created_at
limit 1;

set local role authenticated;

-- A valid but unlinked Firebase UID must resolve to NULL.
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'iss', 'https://securetoken.google.com/bower-87b84',
    'aud', 'bower-87b84',
    'sub', 'firebase-test-unlinked',
    'role', 'authenticated'
  )::text,
  true
);
select
  'unlinked_firebase_uid_returns_null' as test,
  private.current_bower_user_id() is null as passed;

-- The mapped Firebase UID resolves to the canonical UUID, under the invoker role.
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'iss', 'https://securetoken.google.com/bower-87b84',
    'aud', 'bower-87b84',
    'sub', 'firebase-test-linked-' || txid_current()::text,
    'role', 'authenticated'
  )::text,
  true
);
select
  'linked_firebase_uid_resolves_to_canonical_user' as test,
  private.current_bower_user_id() is not null as passed;

-- Wrong audience must be rejected even if issuer and subject look valid.
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'iss', 'https://securetoken.google.com/bower-87b84',
    'aud', 'wrong-project',
    'sub', 'firebase-test-linked-' || txid_current()::text,
    'role', 'authenticated'
  )::text,
  true
);
select
  'wrong_firebase_audience_returns_null' as test,
  private.current_bower_user_id() is null as passed;

-- An unexpected issuer must resolve to NULL.
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'iss', 'https://attacker.example',
    'aud', 'bower-87b84',
    'sub', 'firebase-test-linked-' || txid_current()::text,
    'role', 'authenticated'
  )::text,
  true
);
select
  'unexpected_issuer_returns_null' as test,
  private.current_bower_user_id() is null as passed;

-- Anonymous requests can invoke the helper but must not see mapping rows.
reset role;
set local role anon;
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'iss', 'https://attacker.example',
    'aud', 'bower-87b84',
    'sub', 'firebase-test-linked-' || txid_current()::text,
    'role', 'anon'
  )::text,
  true
);
select
  'anonymous_identity_resolves_to_null' as test,
  private.current_bower_user_id() is null as passed;
select
  'anonymous_mapping_table_reads_no_rows' as test,
  count(*) = 0 as passed
from private.firebase_identity_links;
reset role;

-- A valid legacy Supabase JWT preserves its UUID subject.
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'iss', 'https://kgxyhvzimgybgpuvbcry.supabase.co/auth/v1',
    'sub', '00000000-0000-4000-8000-000000000001',
    'role', 'authenticated'
  )::text,
  true
);
select
  'legacy_supabase_uuid_subject_resolves' as test,
  private.current_bower_user_id() = '00000000-0000-4000-8000-000000000001'::uuid as passed;


-- Legacy public RPCs include anon/service_role EXECUTE grants. Their default
-- parameter expressions must be able to call the helper without exposing rows.
select
  'anon_can_execute_identity_helper' as test,
  has_function_privilege('anon', 'private.current_bower_user_id()', 'EXECUTE') as passed;
select
  'service_role_can_execute_identity_helper' as test,
  has_function_privilege('service_role', 'private.current_bower_user_id()', 'EXECUTE') as passed;
select
  'anon_select_is_rls_limited' as test,
  has_table_privilege('anon', 'private.firebase_identity_links', 'SELECT')
  and not exists (
    select 1
    from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    cross join lateral unnest(p.polroles) as granted_role
    where n.nspname = 'private'
      and c.relname = 'firebase_identity_links'
      and granted_role = 'anon'::regrole
  ) as passed;

rollback;
