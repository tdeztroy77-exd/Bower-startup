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

rollback;
