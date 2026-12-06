-- Bower Firebase identity compatibility for existing database functions.
-- DRAFT ONLY. Requires 29-firebase-identity-bridge.sql first.
-- Run only in an isolated local/test Supabase database after reviewing the
-- identity bridge. This file does not rewrite table or Storage policies.

begin;

-- Property access: preserve the current ownership, landlord, company and
-- managing-agent checks, but resolve the actor to Bower's canonical UUID.
create or replace function public.can_access_property(target_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path to pg_catalog
as $function$
  select exists (
    select 1
    from public.properties p
    where p.id = target_property_id
      and (
        p.user_id = private.current_bower_user_id()
        or (
          p.landlord_id is not null
          and exists (
            select 1
            from public.managed_landlords ml
            where ml.id = p.landlord_id
              and ml.user_id = private.current_bower_user_id()
          )
        )
        or exists (
          select 1
          from public.managed_landlords ml
          where ml.id = p.landlord_id
            and public.is_company_member(ml.company_id, private.current_bower_user_id())
        )
        or (
          p.managing_agent_id is not null
          and exists (
            select 1
            from public.team_members tm
            where tm.id = p.managing_agent_id
              and tm.user_id = private.current_bower_user_id()
              and tm.status = 'active'
              and tm.accepted_at is not null
          )
        )
      )
  );
$function$;

-- Default actor arguments must resolve Firebase users, not auth.uid()'s
-- UUID cast of the Firebase string subject.
create or replace function public.company_member_id(
  p_company_id uuid,
  p_user uuid default private.current_bower_user_id()
)
returns uuid
language sql
stable
security definer
set search_path to pg_catalog, public, pg_temp
as $function$
  select case
    when coalesce(auth.jwt() ->> 'role', '') <> 'service_role'
      and p_user is distinct from private.current_bower_user_id()
    then null
    else (
      select m.id
      from public.team_members m
      where m.company_id = p_company_id
        and m.user_id = p_user
        and m.status = 'active'
      limit 1
    )
  end;
$function$;

create or replace function public.company_role(
  p_company_id uuid,
  p_user uuid default private.current_bower_user_id()
)
returns text
language sql
stable
security definer
set search_path to pg_catalog, public, pg_temp
as $function$
  select case
    when coalesce(auth.jwt() ->> 'role', '') <> 'service_role'
      and p_user is distinct from private.current_bower_user_id()
    then null
    when p_user is null then null
    when exists (
      select 1
      from public.companies c
      where c.id = p_company_id
        and c.owner_id = p_user
    ) then 'admin'
    else (
      select tm.role
      from public.team_members tm
      where tm.company_id = p_company_id
        and tm.user_id = p_user
        and tm.status = 'active'
      order by tm.invited_at asc
      limit 1
    )
  end;
$function$;

create or replace function public.is_company_admin(
  p_company_id uuid,
  p_user uuid default private.current_bower_user_id()
)
returns boolean
language sql
stable
security definer
set search_path to pg_catalog, public, pg_temp
as $function$
  select public.company_role(p_company_id, p_user) in ('admin', 'manager');
$function$;

-- Keep both existing overloads and their argument signatures.
create or replace function public.is_company_member(
  target_company_id uuid
)
returns boolean
language sql
stable
security definer
set search_path to pg_catalog
as $function$
  select exists (
    select 1
    from public.companies c
    where c.id = target_company_id
      and c.owner_id = private.current_bower_user_id()
  )
  or exists (
    select 1
    from public.team_members tm
    where tm.company_id = target_company_id
      and tm.user_id = private.current_bower_user_id()
      and tm.status = 'active'
      and tm.accepted_at is not null
  );
$function$;

create or replace function public.is_company_member(
  p_company_id uuid,
  p_user uuid
)
returns boolean
language sql
stable
security definer
set search_path to pg_catalog, public, pg_temp
as $function$
  select public.company_role(p_company_id, p_user) is not null;
$function$;

-- Give policies a uniquely named one-argument helper. The two-argument
-- is_company_member overload has a legacy default, which makes CREATE POLICY
-- calls to the one-argument overload ambiguous when policies are recreated.
-- Preserve the original one-argument semantics (accepted_at is required).
create or replace function public.is_company_member_current(
  target_company_id uuid
)
returns boolean
language sql
stable
security definer
set search_path to pg_catalog, public, private
as $function$
  select exists (
    select 1
    from public.companies c
    where c.id = target_company_id
      and c.owner_id = private.current_bower_user_id()
  )
  or exists (
    select 1
    from public.team_members tm
    where tm.company_id = target_company_id
      and tm.user_id = private.current_bower_user_id()
      and tm.status = 'active'
      and tm.accepted_at is not null
  );
$function$;

revoke all on function public.is_company_member_current(uuid) from public;
grant execute on function public.is_company_member_current(uuid)
  to anon, authenticated, service_role;

-- Company unread counts must use the same canonical actor identity.
create or replace function public.company_unread_counts(p_company_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to pg_catalog, public, pg_temp
as $function$
  select coalesce(jsonb_object_agg(c.id::text, counts.n), '{}'::jsonb)
  from public.company_channels c
  join lateral (
    select count(*)::int as n
    from public.company_messages m
    left join public.company_channel_reads r
      on r.channel_id = c.id
     and r.member_id = (
       select tm.id
       from public.team_members tm
       where tm.user_id = private.current_bower_user_id()
         and tm.company_id = c.company_id
         and tm.status = 'active'
       limit 1
     )
    where m.channel_id = c.id
      and m.deleted_at is null
      and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)
  ) counts on true
  where c.company_id = p_company_id
    and public.is_company_member(p_company_id, private.current_bower_user_id());
$function$;

-- Preserve service-role/system invocation while ensuring authenticated callers
-- cannot create or fetch a subscription for another canonical Bower user.
create or replace function public.ensure_subscription(p_user uuid)
returns public.subscriptions
language plpgsql
security definer
set search_path to pg_catalog
as $function$
declare
  s public.subscriptions;
  actor_user_id uuid;
begin
  actor_user_id := private.current_bower_user_id();

  if (auth.jwt() ->> 'role') = 'authenticated'
     and actor_user_id is distinct from p_user then
    raise exception 'forbidden';
  end if;

  select * into s
  from public.subscriptions
  where user_id = p_user;

  if not found then
    insert into public.subscriptions (
      user_id, plan_code, status, trial_ends_at, current_period_start
    )
    values (
      p_user, 'pro', 'trialing', now() + interval '14 days', now()
    )
    on conflict (user_id) do nothing
    returning * into s;

    if s.id is null then
      select * into s
      from public.subscriptions
      where user_id = p_user;
    else
      insert into public.subscription_events (
        user_id, event, to_plan, to_status, reason, actor
      )
      values (
        p_user, 'created', 'pro', 'trialing', 'auto: signup', 'system'
      );
    end if;
  end if;

  return s;
end;
$function$;

-- The trigger is SECURITY DEFINER in the existing schema. Reject an
-- authenticated but unlinked identity instead of silently skipping the guard.
create or replace function public.guard_team_member_self_update()
returns trigger
language plpgsql
security definer
set search_path to pg_catalog, public, pg_temp
as $function$
declare
  actor_user_id uuid;
begin
  actor_user_id := private.current_bower_user_id();

  if (auth.jwt() ->> 'role') = 'authenticated'
     and actor_user_id is null then
    raise exception 'unlinked_identity_forbidden';
  end if;

  if actor_user_id is not null
     and actor_user_id = old.user_id
     and not public.is_company_admin(old.company_id, actor_user_id) then
    if new.role is distinct from old.role
       or new.status is distinct from old.status
       or new.company_id is distinct from old.company_id
       or new.user_id is distinct from old.user_id then
      raise exception 'self_profile_update_forbidden';
    end if;
  end if;

  return new;
end;
$function$;

-- Trigger-only functions should not be callable as exposed RPCs. PostgreSQL
-- checks EXECUTE at trigger creation; the existing triggers remain attached.
revoke all on function public.guard_team_member_self_update()
  from public, anon, authenticated;
grant execute on function public.guard_team_member_self_update() to service_role;

revoke all on function public.sync_landlord_channel()
  from public, anon, authenticated;
grant execute on function public.sync_landlord_channel() to service_role;

commit;
