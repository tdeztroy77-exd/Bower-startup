-- Bower Firebase -> canonical UUID identity bridge
-- DRAFT ONLY: review and apply through the controlled migration process.
-- Does not rewrite existing RLS policies or change authentication flows.

begin;

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

create table if not exists private.firebase_identity_links (
  firebase_uid text primary key,
  user_id uuid not null unique references auth.users(id) on delete restrict,
  linked_at timestamptz not null default now(),
  linked_by uuid null references auth.users(id) on delete set null,
  constraint firebase_identity_links_uid_nonempty
    check (length(btrim(firebase_uid)) between 1 and 128)
);

comment on table private.firebase_identity_links is
  'Trusted one-to-one mapping from Firebase Auth UID to Bower canonical auth.users UUID. Writes are server-admin only.';
comment on column private.firebase_identity_links.firebase_uid is
  'Firebase Authentication UID (JWT sub); never accept from an unverified client payload.';
comment on column private.firebase_identity_links.user_id is
  'Existing canonical Bower UUID. Preserve all current UUID foreign keys.';

alter table private.firebase_identity_links enable row level security;
revoke all on table private.firebase_identity_links from public, anon, authenticated;
grant select, insert on table private.firebase_identity_links to service_role;

create or replace function private.current_bower_user_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, private
as $function$
  select case
    when (select auth.jwt() ->> 'iss') =
      'https://securetoken.google.com/bower-87b84'
      and (select auth.jwt() ->> 'aud') = 'bower-87b84'
    then (
      select link.user_id
      from private.firebase_identity_links as link
      where link.firebase_uid = (select auth.jwt() ->> 'sub')
    )
    when (select auth.jwt() ->> 'iss') =
      'https://kgxyhvzimgybgpuvbcry.supabase.co/auth/v1'
      and (select auth.jwt() ->> 'sub') ~*
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then ((select auth.jwt() ->> 'sub')::uuid)
    else null
  end;
$function$;

revoke all on function private.current_bower_user_id() from public, anon;
grant execute on function private.current_bower_user_id() to authenticated;

commit;
