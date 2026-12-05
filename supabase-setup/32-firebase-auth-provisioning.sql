-- Firebase identity provisioning helpers.
-- DRAFT ONLY: review and apply only after validating migrations 29-31 in a
-- non-production database. Provisioning and revocation RPCs are service-role
-- only; the caller-scoped identity resolver is tightened for verified tokens
-- and enforces the Firebase refresh-token revocation cutoff during RLS checks.

begin;

create or replace function public.resolve_firebase_identity(p_firebase_uid text)
returns uuid
language plpgsql
stable
security definer
set search_path = pg_catalog, private
as $function$
declare
  result_user_id uuid;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'service_role_required';
  end if;

  select link.user_id
    into result_user_id
  from private.firebase_identity_links as link
  where link.firebase_uid = p_firebase_uid;

  return result_user_id;
end;
$function$;

create or replace function public.find_bower_user_id_by_email(p_email text)
returns uuid
language plpgsql
stable
security definer
set search_path = pg_catalog, auth
as $function$
declare
  result_user_id uuid;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'service_role_required';
  end if;

  select users.id
    into result_user_id
  from auth.users as users
  where lower(users.email) = lower(btrim(p_email))
  order by users.created_at asc
  limit 1;

  return result_user_id;
end;
$function$;

create or replace function public.link_firebase_identity(
  p_firebase_uid text,
  p_user_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, private, auth
as $function$
declare
  existing_user_id uuid;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'service_role_required';
  end if;

  if p_firebase_uid is null or length(btrim(p_firebase_uid)) not between 1 and 128 then
    raise exception 'invalid_firebase_uid';
  end if;

  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'canonical_user_not_found';
  end if;

  insert into private.firebase_identity_links (firebase_uid, user_id, linked_by)
  values (p_firebase_uid, p_user_id, null)
  on conflict do nothing;

  select link.user_id
    into existing_user_id
  from private.firebase_identity_links as link
  where link.firebase_uid = p_firebase_uid;

  if existing_user_id is distinct from p_user_id then
    raise exception 'firebase_identity_already_linked';
  end if;

  return existing_user_id;
end;
$function$;

alter table private.firebase_identity_links
  add column if not exists tokens_valid_after timestamptz
  not null default 'epoch'::timestamptz;

-- Tighten the shared identity resolver so unverified Firebase tokens cannot
-- reach user-scoped RLS policies, even when the Firebase UID was linked before.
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
      and (select auth.jwt() ->> 'email_verified') = 'true'
      and (select auth.jwt() ->> 'role') = 'authenticated'
    then (
      select link.user_id
      from private.firebase_identity_links as link
      where link.firebase_uid = (select auth.jwt() ->> 'sub')
        and to_timestamp(coalesce((select auth.jwt() ->> 'auth_time')::double precision, 0))
          >= link.tokens_valid_after
    )
    when (select auth.jwt() ->> 'iss') =
      'https://kgxyhvzimgybgpuvbcry.supabase.co/auth/v1'
    then auth.uid()
    else null
  end;
$function$;

revoke all on function private.current_bower_user_id() from public;
grant execute on function private.current_bower_user_id()
  to anon, authenticated, service_role;

create or replace function public.set_firebase_tokens_valid_after(
  p_firebase_uid text,
  p_tokens_valid_after timestamptz
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, private
as $function$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'service_role_required';
  end if;

  update private.firebase_identity_links
  set tokens_valid_after = p_tokens_valid_after
  where firebase_uid = p_firebase_uid;

  if not found then
    raise exception 'firebase_identity_not_found';
  end if;
end;
$function$;

revoke all on function public.set_firebase_tokens_valid_after(text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.set_firebase_tokens_valid_after(text, timestamptz)
  to service_role;

create or replace function public.current_bower_user_id()
returns uuid
language sql
stable
security invoker
set search_path = pg_catalog, private
as $function$
  select private.current_bower_user_id();
$function$;

revoke all on function public.current_bower_user_id() from public, anon;
grant execute on function public.current_bower_user_id() to authenticated;

revoke all on function public.resolve_firebase_identity(text) from public, anon, authenticated;
revoke all on function public.find_bower_user_id_by_email(text) from public, anon, authenticated;
revoke all on function public.link_firebase_identity(text, uuid) from public, anon, authenticated;

grant execute on function public.resolve_firebase_identity(text) to service_role;
grant execute on function public.find_bower_user_id_by_email(text) to service_role;
grant execute on function public.link_firebase_identity(text, uuid) to service_role;

commit;
