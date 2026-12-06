-- Bower Firebase -> canonical UUID identity bridge
-- Applied to Supabase project kgxyhvzimgybgpuvbcry on 2026-12-06 as firebase_identity_bridge_29.
-- This migration creates the mapping and a SECURITY INVOKER resolver only.
-- It deliberately does NOT rewrite existing RLS policies or app auth flows.

begin;

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to anon, authenticated, service_role;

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

-- The authenticated role can read only the mapping for its own verified Firebase
-- subject. No authenticated INSERT, UPDATE, or DELETE privileges are granted.
revoke all on table private.firebase_identity_links from public, anon, authenticated;
-- Anonymous callers may reach the helper's default-argument expression on legacy
-- SECURITY DEFINER RPCs. SELECT remains harmless: RLS has no anon policy.
grant select on table private.firebase_identity_links to anon, authenticated;
grant select, insert on table private.firebase_identity_links to service_role;

drop policy if exists firebase_identity_links_self_select
  on private.firebase_identity_links;

create policy firebase_identity_links_self_select
  on private.firebase_identity_links
  for select
  to authenticated
  using (
    (select auth.jwt() ->> 'iss') = 'https://securetoken.google.com/bower-87b84'
    and (select auth.jwt() ->> 'aud') = 'bower-87b84'
    and firebase_uid = (select auth.jwt() ->> 'sub')
  );

-- SECURITY INVOKER is intentional: the mapping table's RLS policy remains active.
-- The helper returns NULL for invalid or unlinked Firebase identities.
create or replace function private.current_bower_user_id()
returns uuid
language sql
stable
security invoker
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
    then auth.uid()
    else null
  end;
$function$;

revoke all on function private.current_bower_user_id() from public, anon;
-- Existing public SECURITY DEFINER functions retain their current EXECUTE ACLs,
-- including a few anon/service_role grants. Their default-argument expressions
-- can invoke this helper before entering the function body. The helper returns
-- NULL for anon/untrusted tokens; anon has SELECT but no matching RLS policy.
grant execute on function private.current_bower_user_id()
  to anon, authenticated, service_role;

commit;
