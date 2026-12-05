-- Read-only identity bridge smoke tests.
-- Run only after the draft migration is applied in an isolated/test database.
-- Requires at least one existing auth.users row for the linked-UID test.
begin;

-- An unlinked Firebase UID must resolve to NULL.
select set_config(
  'request.jwt.claims',
  '{"iss":"https://securetoken.google.com/bower-87b84","aud":"bower-87b84","sub":"firebase-test-unlinked","role":"authenticated"}',
  true
);
select
  'unlinked_firebase_uid_returns_null' as test,
  private.current_bower_user_id() is null as passed;

-- A linked Firebase UID resolves to the existing canonical UUID.
insert into private.firebase_identity_links (firebase_uid, user_id)
select 'firebase-test-linked', id
from auth.users
order by created_at
limit 1;

select set_config(
  'request.jwt.claims',
  '{"iss":"https://securetoken.google.com/bower-87b84","aud":"bower-87b84","sub":"firebase-test-linked","role":"authenticated"}',
  true
);
select
  'linked_firebase_uid_resolves_to_canonical_user' as test,
  private.current_bower_user_id() is not null as passed;

-- An unexpected issuer must resolve to NULL.
select set_config(
  'request.jwt.claims',
  '{"iss":"https://attacker.example","aud":"bower-87b84","sub":"firebase-test-unlinked","role":"authenticated"}',
  true
);
select
  'unexpected_issuer_returns_null' as test,
  private.current_bower_user_id() is null as passed;

-- A valid Supabase issuer and UUID subject should preserve legacy identity.
select set_config(
  'request.jwt.claims',
  '{"iss":"https://kgxyhvzimgybgpuvbcry.supabase.co/auth/v1","sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
select
  'legacy_supabase_uuid_subject_resolves' as test,
  private.current_bower_user_id() = '00000000-0000-4000-8000-000000000001'::uuid as passed;

rollback;
