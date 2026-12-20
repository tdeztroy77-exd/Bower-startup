-- 82-canonical-workspaces-and-memberships.sql
-- Canonical workspace ownership foundation.
-- This migration is additive: existing company, team-member, user and property
-- identifiers remain unchanged. No customer records are deleted or rewritten
-- except for adding the derived properties.workspace_id relationship.

begin;

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  workspace_type text not null check (workspace_type in ('personal', 'company')),
  name text not null check (char_length(btrim(name)) between 1 and 160),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  company_id uuid references public.companies(id) on delete restrict,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspaces_type_owner_check check (
    (workspace_type = 'personal' and company_id is null)
    or (workspace_type = 'company' and company_id is not null)
  )
);

create unique index if not exists workspaces_personal_owner_uidx
  on public.workspaces(owner_user_id)
  where workspace_type = 'personal';

create unique index if not exists workspaces_company_uidx
  on public.workspaces(company_id)
  where workspace_type = 'company';

create table if not exists public.workspace_memberships (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  invitation_email text,
  role text not null,
  status text not null check (status in ('active', 'invited', 'suspended', 'removed')),
  permissions jsonb not null default '{}'::jsonb,
  invited_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspace_memberships_identity_check check (
    user_id is not null or invitation_email is not null
  ),
  constraint workspace_memberships_acceptance_check check (
    (status = 'active' and user_id is not null and accepted_at is not null)
    or status <> 'active'
  )
);

create unique index if not exists workspace_memberships_user_uidx
  on public.workspace_memberships(workspace_id, user_id)
  where user_id is not null;

create unique index if not exists workspace_memberships_invitation_email_uidx
  on public.workspace_memberships(workspace_id, lower(invitation_email))
  where invitation_email is not null;

create index if not exists workspace_memberships_user_status_idx
  on public.workspace_memberships(user_id, status)
  where user_id is not null;

create index if not exists workspace_memberships_workspace_status_idx
  on public.workspace_memberships(workspace_id, status);

alter table public.workspaces enable row level security;
alter table public.workspace_memberships enable row level security;

create or replace function private.is_workspace_member(
  p_workspace_id uuid,
  p_user_id uuid default private.current_bower_user_id()
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select
    p_user_id is not null
    and (
      (coalesce(auth.jwt() ->> 'role', '') = 'service_role')
      or p_user_id = private.current_bower_user_id()
    )
    and exists (
      select 1
      from public.workspace_memberships wm
      where wm.workspace_id = p_workspace_id
        and wm.user_id = p_user_id
        and wm.status = 'active'
        and wm.accepted_at is not null
    );
$function$;

create or replace function private.can_manage_workspace(
  p_workspace_id uuid,
  p_user_id uuid default private.current_bower_user_id()
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select
    p_user_id is not null
    and (
      (coalesce(auth.jwt() ->> 'role', '') = 'service_role')
      or p_user_id = private.current_bower_user_id()
    )
    and exists (
      select 1
      from public.workspace_memberships wm
      where wm.workspace_id = p_workspace_id
        and wm.user_id = p_user_id
        and wm.status = 'active'
        and wm.accepted_at is not null
        and wm.role in ('owner', 'admin')
    );
$function$;

create or replace function private.can_manage_workspace_properties(
  p_workspace_id uuid,
  p_user_id uuid default private.current_bower_user_id()
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select
    p_user_id is not null
    and (
      coalesce(auth.jwt() ->> 'role', '') = 'service_role'
      or p_user_id = private.current_bower_user_id()
    )
    and exists (
      select 1
      from public.workspace_memberships wm
      where wm.workspace_id = p_workspace_id
        and wm.user_id = p_user_id
        and wm.status = 'active'
        and wm.accepted_at is not null
        and wm.role in ('owner', 'admin', 'manager')
    );
$function$;

revoke all on function private.can_manage_workspace_properties(uuid, uuid) from public, anon;
grant execute on function private.can_manage_workspace_properties(uuid, uuid) to authenticated, service_role;

revoke all on function private.is_workspace_member(uuid, uuid) from public, anon;
revoke all on function private.can_manage_workspace(uuid, uuid) from public, anon;
grant execute on function private.is_workspace_member(uuid, uuid) to authenticated, service_role;
grant execute on function private.can_manage_workspace(uuid, uuid) to authenticated, service_role;

drop policy if exists workspaces_select_member on public.workspaces;
create policy workspaces_select_member
  on public.workspaces for select to authenticated
  using (private.is_workspace_member(id));

drop policy if exists workspaces_update_admin on public.workspaces;
create policy workspaces_update_admin
  on public.workspaces for update to authenticated
  using (private.can_manage_workspace(id))
  with check (private.can_manage_workspace(id));

drop policy if exists workspace_memberships_select_scoped on public.workspace_memberships;
create policy workspace_memberships_select_scoped
  on public.workspace_memberships for select to authenticated
  using (
    user_id = private.current_bower_user_id()
    or (
      status = 'invited'
      and invitation_email is not null
      and lower(invitation_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
    or private.can_manage_workspace(workspace_id)
  );

drop policy if exists workspace_memberships_insert_admin on public.workspace_memberships;
create policy workspace_memberships_insert_admin
  on public.workspace_memberships for insert to authenticated
  with check (private.can_manage_workspace(workspace_id));

drop policy if exists workspace_memberships_update_admin on public.workspace_memberships;
create policy workspace_memberships_update_admin
  on public.workspace_memberships for update to authenticated
  using (private.can_manage_workspace(workspace_id))
  with check (private.can_manage_workspace(workspace_id));

-- Invited users may accept only their own pending membership. The trigger
-- validates the authenticated identity and invitation email before activation.
drop policy if exists workspace_memberships_accept_invite on public.workspace_memberships;
create policy workspace_memberships_accept_invite
  on public.workspace_memberships for update to authenticated
  using (
    status = 'invited'
    and (
      user_id = private.current_bower_user_id()
      or (
        invitation_email is not null
        and lower(invitation_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      )
    )
  )
  with check (
    user_id = private.current_bower_user_id()
    and status = 'active'
    and accepted_at is not null
  );

drop policy if exists workspace_memberships_delete_admin on public.workspace_memberships;
create policy workspace_memberships_delete_admin
  on public.workspace_memberships for delete to authenticated
  using (private.can_manage_workspace(workspace_id));

revoke all on public.workspaces, public.workspace_memberships from public, anon;
grant select, update on public.workspaces to authenticated;
grant select, insert, update, delete on public.workspace_memberships to authenticated;
grant all on public.workspaces, public.workspace_memberships to service_role;

-- Workspace identity and owner memberships are immutable through ordinary
-- workspace administration. Ownership transfers need a dedicated audited flow.
create or replace function private.guard_workspace_identity()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if new.id is distinct from old.id
     or new.workspace_type is distinct from old.workspace_type
     or new.owner_user_id is distinct from old.owner_user_id
     or new.company_id is distinct from old.company_id then
    raise exception 'Workspace identity is immutable';
  end if;
  return new;
end;
$function$;

revoke all on function private.guard_workspace_identity() from public, anon, authenticated;
drop trigger if exists guard_workspace_identity_before_update on public.workspaces;
create trigger guard_workspace_identity_before_update
  before update on public.workspaces
  for each row execute function private.guard_workspace_identity();

create or replace function private.guard_workspace_owner_membership()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_owner_user_id uuid;
begin
  select w.owner_user_id into v_owner_user_id
  from public.workspaces w
  where w.id = old.workspace_id;

  if tg_op = 'DELETE' then
    if old.user_id = v_owner_user_id then
      raise exception 'Workspace owner membership cannot be removed or downgraded';
    end if;
    return old;
  end if;

  if old.user_id = v_owner_user_id then
    if new.workspace_id is distinct from old.workspace_id
       or new.user_id is distinct from old.user_id
       or new.status is distinct from 'active'
       or new.accepted_at is null
       or new.role is distinct from (
          case
            when exists (
              select 1 from public.workspaces w
              where w.id = old.workspace_id and w.workspace_type = 'personal'
            ) then 'owner' else 'admin'
          end
       ) then
      raise exception 'Workspace owner membership cannot be removed or downgraded';
    end if;
  end if;

  return new;
end;
$function$;

revoke all on function private.guard_workspace_owner_membership() from public, anon, authenticated;
drop trigger if exists guard_workspace_owner_membership_before_change on public.workspace_memberships;
create trigger guard_workspace_owner_membership_before_change
  before update or delete on public.workspace_memberships
  for each row execute function private.guard_workspace_owner_membership();

-- Workspace administrators can manage ordinary memberships, but only the
-- immutable workspace owner can grant company-admin authority. The owner role
-- is reserved for the owner of a personal workspace.
create or replace function private.guard_workspace_membership_role()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_owner_user_id uuid;
  v_workspace_type text;
  v_actor uuid := private.current_bower_user_id();
  v_actor_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_is_service_role boolean := coalesce(auth.jwt() ->> 'role', '') = 'service_role';
begin
  if tg_op = 'DELETE' then
    select w.owner_user_id into v_owner_user_id
      from public.workspaces w
     where w.id = old.workspace_id;

    if old.user_id = v_owner_user_id then
      raise exception 'Workspace owner membership cannot be removed or downgraded';
    end if;

    if not v_is_service_role
       and old.role = 'admin'
       and v_actor is distinct from v_owner_user_id then
      raise exception 'Only workspace owner can remove an administrator membership';
    end if;

    return old;
  end if;

  if tg_op = 'UPDATE' and not v_is_service_role then
    if new.workspace_id is distinct from old.workspace_id then
      raise exception 'Workspace membership identity is immutable';
    end if;

    if new.user_id is distinct from old.user_id
       and not (
         old.status = 'invited'
         and new.status = 'active'
         and old.user_id is null
         and new.user_id = v_actor
       ) then
      raise exception 'Workspace membership identity is immutable';
    end if;
  end if;

  select w.owner_user_id, w.workspace_type
    into v_owner_user_id, v_workspace_type
    from public.workspaces w
   where w.id = new.workspace_id;

  if new.role = 'owner'
     and (v_workspace_type <> 'personal' or new.user_id is distinct from v_owner_user_id) then
    raise exception 'Workspace owner role is reserved for the personal workspace owner';
  end if;

  if new.user_id = v_owner_user_id then
    if new.status is distinct from 'active'
       or new.accepted_at is null
       or new.role is distinct from (
          case
            when v_workspace_type = 'personal' then 'owner' else 'admin'
          end
       ) then
      raise exception 'Workspace owner membership cannot be removed or downgraded';
    end if;
  end if;

  -- Existing active memberships remain administrable. New memberships and
  -- reactivations cannot be granted by an administrator on another user's behalf.
  if not v_is_service_role
     and new.status = 'active'
     and new.user_id is distinct from v_actor
     and new.user_id is distinct from v_owner_user_id then
    if tg_op = 'INSERT' then
      raise exception 'Only the invited user can accept their workspace membership';
    elsif old.status is distinct from 'active' then
      raise exception 'Only the invited user can accept their workspace membership';
    end if;
  end if;

  if not v_is_service_role and tg_op = 'UPDATE' then
    if old.status = 'invited' and new.status = 'active' then
      if new.user_id is distinct from v_actor
         or (old.user_id is not null and old.user_id is distinct from v_actor) then
        raise exception 'Only the invited user can accept their workspace membership';
      end if;

      if new.workspace_id is distinct from old.workspace_id
         or new.role is distinct from old.role
         or new.permissions is distinct from old.permissions
         or new.invitation_email is distinct from old.invitation_email
         or new.invited_by is distinct from old.invited_by then
        raise exception 'Invitation acceptance cannot change membership permissions or identity';
      end if;

      if old.invitation_email is not null
         and lower(old.invitation_email) is distinct from v_actor_email then
        raise exception 'Workspace invitation email does not match the authenticated user';
      end if;
    end if;
  end if;

  if not v_is_service_role
     and tg_op = 'INSERT'
     and new.status = 'active'
     and new.user_id = v_actor
     and new.invitation_email is not null
     and lower(new.invitation_email) is distinct from v_actor_email then
    raise exception 'Workspace invitation email does not match the authenticated user';
  end if;

  if not v_is_service_role then
    if tg_op = 'INSERT' and new.role = 'admin'
       and new.user_id is distinct from v_owner_user_id
       and v_actor is distinct from v_owner_user_id then
      raise exception 'Only workspace owner can grant admin role';
    end if;

    if tg_op = 'UPDATE' then
      if old.role = 'admin' and v_actor is distinct from v_owner_user_id then
        raise exception 'Only workspace owner can modify an administrator membership';
      end if;

      if new.role = 'admin'
         and old.role is distinct from 'admin'
         and new.user_id is distinct from v_owner_user_id
         and v_actor is distinct from v_owner_user_id then
        raise exception 'Only workspace owner can grant admin role';
      end if;
    end if;
  end if;

  if v_is_service_role then
    if tg_op = 'INSERT'
       and new.role = 'admin'
       and new.user_id is distinct from v_owner_user_id
       and (new.status <> 'active' or new.invited_by is distinct from v_owner_user_id) then
      raise exception 'Only workspace owner can grant admin role';
    end if;

    if tg_op = 'UPDATE' then
      if old.role = 'admin' and old.user_id is distinct from v_owner_user_id then
        if not (
          old.status in ('invited', 'removed', 'suspended')
          and new.status = 'active'
          and new.role = 'admin'
          and new.invited_by = v_owner_user_id
        ) then
          raise exception 'Only workspace owner can modify an administrator membership';
        end if;
      elsif new.role = 'admin' and new.user_id is distinct from v_owner_user_id then
        if not (
          old.status in ('invited', 'removed', 'suspended')
          and new.status = 'active'
          and new.invited_by = v_owner_user_id
        ) then
          raise exception 'Only workspace owner can grant admin role';
        end if;
      end if;
    end if;
  end if;

  return new;
end;
$function$;

revoke all on function private.guard_workspace_membership_role() from public, anon, authenticated;
-- Installed after the legacy membership backfill so existing active team members
-- are migrated as trusted historical records, not as new user-initiated grants.

-- Backfill every existing Auth user with one personal workspace.
insert into public.workspaces (workspace_type, name, owner_user_id)
select
  'personal',
  coalesce(
    nullif(btrim(up.full_name), ''),
    nullif(btrim(split_part(coalesce(u.email, ''), '@', 1)), ''),
    'Personal workspace'
  ),
  u.id
from auth.users u
left join public.user_profiles up on up.user_id = u.id
on conflict (owner_user_id) where workspace_type = 'personal' do nothing;

-- Existing users receive their personal-workspace owner membership as well.
insert into public.workspace_memberships (
  workspace_id, user_id, role, status, accepted_at
)
select w.id, u.id, 'owner', 'active', now()
from auth.users u
join public.workspaces w
  on w.workspace_type = 'personal' and w.owner_user_id = u.id
on conflict (workspace_id, user_id) where user_id is not null do nothing;

-- Every existing company receives exactly one company workspace.
insert into public.workspaces (workspace_type, name, owner_user_id, company_id)
select 'company', c.name, c.owner_id, c.id
from public.companies c
on conflict (company_id) where workspace_type = 'company' do nothing;

-- Company owners are active administrators by definition.
insert into public.workspace_memberships (
  workspace_id, user_id, role, status, accepted_at
)
select w.id, c.owner_id, 'admin', 'active', coalesce(c.created_at, now())
from public.companies c
join public.workspaces w on w.company_id = c.id and w.workspace_type = 'company'
on conflict (workspace_id, user_id) where user_id is not null do nothing;

-- Existing team-member records remain the invitation/membership source of
-- truth during compatibility. Pending invitations never become access grants.
insert into public.workspace_memberships (
  workspace_id, user_id, invitation_email, role, status,
  invited_by, accepted_at
)
select
  w.id,
  tm.user_id,
  lower(nullif(btrim(tm.email), '')),
  tm.role,
  case
    when tm.status = 'active' and tm.accepted_at is not null then 'active'
    when tm.status in ('suspended', 'removed') then tm.status
    else 'invited'
  end,
  tm.invited_by,
  case
    when tm.status = 'active' and tm.accepted_at is not null then tm.accepted_at
    else null
  end
from public.team_members tm
join public.workspaces w on w.company_id = tm.company_id and w.workspace_type = 'company'
where tm.user_id is not null
on conflict (workspace_id, user_id) where user_id is not null
do update set
  role = case
    when public.workspace_memberships.role = 'admin' then 'admin'
    else excluded.role
  end,
  status = case
    when public.workspace_memberships.role = 'admin' then public.workspace_memberships.status
    else excluded.status
  end,
  accepted_at = coalesce(public.workspace_memberships.accepted_at, excluded.accepted_at),
  invitation_email = coalesce(public.workspace_memberships.invitation_email, excluded.invitation_email),
  invited_by = coalesce(public.workspace_memberships.invited_by, excluded.invited_by),
  updated_at = now();

insert into public.workspace_memberships (
  workspace_id, invitation_email, role, status, invited_by
)
select
  w.id,
  lower(nullif(btrim(tm.email), '')),
  tm.role,
  case
    when tm.status in ('suspended', 'removed') then tm.status
    else 'invited'
  end,
  tm.invited_by
from public.team_members tm
join public.workspaces w on w.company_id = tm.company_id and w.workspace_type = 'company'
where tm.user_id is null and nullif(btrim(tm.email), '') is not null
on conflict do nothing;

-- Install membership authorization after the trusted legacy backfill. From
-- this point forward, active memberships can only be provisioned for the
-- workspace owner, accepted by the invited user, or created by service_role.
drop trigger if exists guard_workspace_membership_role_before_write on public.workspace_memberships;
create trigger guard_workspace_membership_role_before_write
  before insert or update or delete on public.workspace_memberships
  for each row execute function private.guard_workspace_membership_role();

create or replace function private.sync_team_member_workspace_membership()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_company_id uuid;
  v_workspace_id uuid;
  v_owner_user_id uuid;
  v_user_id uuid;
  v_email text;
  v_membership_role text;
  v_membership_status text;
  v_membership_id uuid;
  v_is_service_role boolean := coalesce(auth.jwt() ->> 'role', '') = 'service_role';
begin
  if tg_op = 'DELETE' then
    v_company_id := old.company_id;
    v_user_id := old.user_id;
    v_email := nullif(lower(btrim(old.email)), '');
  else
    v_company_id := new.company_id;
    v_user_id := new.user_id;
    v_email := nullif(lower(btrim(new.email)), '');
  end if;

  select w.id, w.owner_user_id
    into v_workspace_id, v_owner_user_id
    from public.workspaces w
   where w.workspace_type = 'company'
     and w.company_id = v_company_id;

  if v_workspace_id is null then
    if tg_op = 'DELETE' then
      return old;
    end if;
    raise exception 'Company workspace must exist before team membership can be synchronised';
  end if;

  if tg_op = 'DELETE' then
    -- Company deletion uses trusted cascades; workspace membership rows are
    -- removed with the workspace itself. Ordinary removals are soft.
    if not v_is_service_role then
      update public.workspace_memberships wm
         set status = 'removed',
             updated_at = now()
       where wm.workspace_id = v_workspace_id
         and (
           (v_user_id is not null and wm.user_id = v_user_id)
           or (
             v_user_id is null
             and v_email is not null
             and wm.user_id is null
             and lower(wm.invitation_email) = v_email
           )
         );
    end if;
    return old;
  end if;

  v_membership_role := case
    when v_user_id = v_owner_user_id or lower(coalesce(new.role, '')) = 'owner' then 'admin'
    else new.role
  end;

  v_membership_status := case
    when lower(coalesce(new.status, '')) = 'suspended' then 'suspended'
    when lower(coalesce(new.status, '')) = 'removed' then 'removed'
    when lower(coalesce(new.status, '')) in ('active', 'accepted')
      and v_user_id is not null
      and new.accepted_at is not null then 'active'
    else 'invited'
  end;

  select wm.id into v_membership_id
    from public.workspace_memberships wm
   where wm.workspace_id = v_workspace_id
     and (
       (v_user_id is not null and wm.user_id = v_user_id)
       or (
         v_email is not null
         and lower(wm.invitation_email) = v_email
         and (wm.user_id is null or wm.user_id = v_user_id)
       )
     )
   order by case when v_user_id is not null and wm.user_id = v_user_id then 0 else 1 end
   limit 1;

  if v_membership_id is null then
    insert into public.workspace_memberships (
      workspace_id, user_id, role, status, permissions,
      invitation_email, invited_by, accepted_at
    )
    values (
      v_workspace_id,
      v_user_id,
      v_membership_role,
      v_membership_status,
      '{}'::jsonb,
      v_email,
      new.invited_by,
      case when v_membership_status = 'active' then new.accepted_at else null end
    );
  else
    update public.workspace_memberships wm
       set user_id = v_user_id,
           role = v_membership_role,
           status = v_membership_status,
           invitation_email = v_email,
           invited_by = new.invited_by,
           accepted_at = case
             when v_membership_status = 'active' then coalesce(new.accepted_at, now())
             else coalesce(new.accepted_at, wm.accepted_at)
           end,
           updated_at = now()
     where wm.id = v_membership_id;
  end if;

  return new;
end;
$function$;

revoke all on function private.sync_team_member_workspace_membership() from public, anon, authenticated;
drop trigger if exists sync_team_member_workspace_membership_after_write on public.team_members;
create trigger sync_team_member_workspace_membership_after_write
  after insert
  or update of company_id, user_id, email, role, status, accepted_at, invited_by
  or delete on public.team_members
  for each row execute function private.sync_team_member_workspace_membership();

create or replace function public.list_active_workspace_members(target_workspace_id uuid)
returns table(user_id uuid, role text)
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select wm.user_id, wm.role
  from public.workspace_memberships wm
  join public.workspaces w on w.id = wm.workspace_id
  where wm.workspace_id = target_workspace_id
    and w.workspace_type = 'company'
    and wm.user_id is not null
    and wm.status = 'active'
    and wm.accepted_at is not null
    and private.is_workspace_member(target_workspace_id);
$function$;

revoke all on function public.list_active_workspace_members(uuid) from public, anon;
grant execute on function public.list_active_workspace_members(uuid) to authenticated, service_role;

create or replace function public.accept_company_invitation(
  p_token_hash text,
  p_user_id uuid,
  p_name text default null,
  p_department text default null,
  p_job_title text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_invitation public.company_invitations;
  v_company public.companies;
  v_member_id uuid;
  v_member_name text;
  v_user_email text;
begin
  if p_user_id is null then
    raise exception 'invitation_user_required';
  end if;

  select lower(u.email) into v_user_email
    from auth.users u
   where u.id = p_user_id;

  if v_user_email is null then
    raise exception 'invitation_user_email_missing';
  end if;

  select * into v_invitation
    from public.company_invitations
   where token_hash = p_token_hash
   for update;

  if not found then
    raise exception 'invitation_not_found';
  end if;

  if v_invitation.status <> 'pending' then
    raise exception 'invitation_not_pending';
  end if;

  if v_invitation.expires_at <= now() then
    update public.company_invitations
       set status = 'expired'
     where id = v_invitation.id;
    raise exception 'invitation_expired';
  end if;

  if lower(v_invitation.email) is distinct from v_user_email then
    raise exception 'invitation_email_mismatch' using errcode = '42501';
  end if;

  select * into v_company
    from public.companies
   where id = v_invitation.company_id;

  if not found then
    raise exception 'invitation_company_missing';
  end if;

  if v_invitation.role = 'admin'
     and v_invitation.invited_by is distinct from v_company.owner_id then
    raise exception 'only_company_owner_can_invite_admin' using errcode = '42501';
  end if;

  v_member_name := coalesce(
    nullif(btrim(p_name), ''),
    nullif(btrim(v_invitation.name), ''),
    split_part(v_invitation.email, '@', 1)
  );

  insert into public.team_members (
    company_id, user_id, name, email, role, department, job_title,
    status, accepted_at, invited_by
  )
  values (
    v_invitation.company_id,
    p_user_id,
    v_member_name,
    v_invitation.email,
    v_invitation.role,
    coalesce(nullif(btrim(p_department), ''), v_invitation.department),
    coalesce(nullif(btrim(p_job_title), ''), v_invitation.job_title),
    'active',
    now(),
    v_invitation.invited_by
  )
  on conflict (company_id, email) do update
    set user_id = excluded.user_id,
        name = excluded.name,
        role = excluded.role,
        department = excluded.department,
        job_title = excluded.job_title,
        status = 'active',
        accepted_at = now(),
        invited_by = excluded.invited_by
  returning id into v_member_id;

  update public.company_invitations
     set status = 'accepted',
         accepted_at = now(),
         accepted_by = p_user_id
   where id = v_invitation.id;

  if v_invitation.invited_by is not null then
    insert into public.notifications (
      company_id, user_id, type, title, message, severity, link, is_read, metadata
    )
    values (
      v_invitation.company_id,
      v_invitation.invited_by,
      'invite_accepted',
      v_member_name || ' joined ' || v_company.name,
      v_member_name || ' accepted your invitation and is now part of the team.',
      'success',
      '/dashboard/company',
      false,
      jsonb_build_object(
        'company_id', v_invitation.company_id,
        'member_name', v_member_name,
        'member_email', v_invitation.email,
        'role', v_invitation.role
      )
    );
  end if;

  return jsonb_build_object(
    'company_id', v_invitation.company_id,
    'company_name', v_company.name,
    'company_slug', v_company.slug,
    'member_id', v_member_id,
    'role', v_invitation.role,
    'member_name', v_member_name
  );
end;
$function$;

revoke all on function public.accept_company_invitation(text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.accept_company_invitation(text, uuid, text, text, text) to service_role;

-- New Auth users receive their personal workspace automatically. This is a
-- separate trigger from profile creation and does not depend on trigger order.
create or replace function private.provision_personal_workspace()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  insert into public.workspaces (workspace_type, name, owner_user_id)
  values (
    'personal',
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(split_part(coalesce(new.email, ''), '@', 1)), ''),
      'Personal workspace'
    ),
    new.id
  )
  on conflict (owner_user_id) where workspace_type = 'personal' do nothing;

  insert into public.workspace_memberships (
    workspace_id, user_id, role, status, accepted_at
  )
  select w.id, new.id, 'owner', 'active', now()
  from public.workspaces w
  where w.workspace_type = 'personal' and w.owner_user_id = new.id
  on conflict (workspace_id, user_id) where user_id is not null do nothing;

  return new;
end;
$function$;

revoke all on function private.provision_personal_workspace() from public, anon, authenticated;
drop trigger if exists provision_personal_workspace_after_signup on auth.users;
create trigger provision_personal_workspace_after_signup
  after insert on auth.users
  for each row execute function private.provision_personal_workspace();

-- New companies automatically receive a workspace and owner membership.
create or replace function private.provision_company_workspace()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_workspace_id uuid;
begin
  insert into public.workspaces (workspace_type, name, owner_user_id, company_id)
  values ('company', new.name, new.owner_id, new.id)
  on conflict (company_id) where workspace_type = 'company'
  do update set name = excluded.name, updated_at = now()
  returning id into v_workspace_id;

  insert into public.workspace_memberships (
    workspace_id, user_id, role, status, accepted_at
  )
  values (v_workspace_id, new.owner_id, 'admin', 'active', now())
  on conflict (workspace_id, user_id) where user_id is not null
  do update set role = 'admin', status = 'active',
                accepted_at = coalesce(public.workspace_memberships.accepted_at, excluded.accepted_at),
                updated_at = now();

  return new;
end;
$function$;

revoke all on function private.provision_company_workspace() from public, anon, authenticated;
drop trigger if exists provision_company_workspace_after_insert on public.companies;
create trigger provision_company_workspace_after_insert
  after insert on public.companies
  for each row execute function private.provision_company_workspace();

-- Make both legacy company-membership function signatures use the same
-- accepted-and-active workspace membership predicate.
create or replace function public.company_role(
  p_company_id uuid,
  p_user uuid default private.current_bower_user_id()
)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select case
    when p_user is null then null
    when coalesce(auth.jwt() ->> 'role', '') <> 'service_role'
      and p_user is distinct from private.current_bower_user_id() then null
    else (
      select wm.role
      from public.workspaces w
      join public.workspace_memberships wm on wm.workspace_id = w.id
      where w.workspace_type = 'company'
        and w.company_id = p_company_id
        and wm.user_id = p_user
        and wm.status = 'active'
        and wm.accepted_at is not null
      order by case wm.role when 'admin' then 0 when 'manager' then 1 else 2 end
      limit 1
    )
  end;
$function$;

create or replace function public.is_company_member(target_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select public.company_role(target_company_id, private.current_bower_user_id()) is not null;
$function$;

create or replace function public.is_company_member(
  p_company_id uuid,
  p_user uuid default private.current_bower_user_id()
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select public.company_role(p_company_id, p_user) is not null;
$function$;

create or replace function public.is_company_admin(
  p_company_id uuid,
  p_user uuid default private.current_bower_user_id()
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
  select public.company_role(p_company_id, p_user) in ('admin', 'manager');
$function$;

revoke all on function public.company_role(uuid, uuid) from public, anon;
revoke all on function public.is_company_member(uuid) from public, anon;
revoke all on function public.is_company_member(uuid, uuid) from public, anon;
revoke all on function public.is_company_admin(uuid, uuid) from public, anon;
grant execute on function public.company_role(uuid, uuid) to authenticated, service_role;
grant execute on function public.is_company_member(uuid) to authenticated, service_role;
grant execute on function public.is_company_member(uuid, uuid) to authenticated, service_role;
grant execute on function public.is_company_admin(uuid, uuid) to authenticated, service_role;

-- Retire duplicate PUBLIC policies that bypass the intended authenticated
-- boundary. Owner/member behavior remains available through explicit policies.
drop policy if exists companies_modify_own on public.companies;
drop policy if exists companies_modify_owner on public.companies;
drop policy if exists companies_modify_owner_authenticated on public.companies;
create policy companies_modify_owner_authenticated
  on public.companies for all to authenticated
  using (owner_id = private.current_bower_user_id())
  with check (owner_id = private.current_bower_user_id());

drop policy if exists team_members_insert_owner on public.team_members;
drop policy if exists team_members_insert_owner_authenticated on public.team_members;
create policy team_members_insert_owner_authenticated
  on public.team_members for insert to authenticated
  with check (
    exists (
      select 1 from public.companies c
      where c.id = team_members.company_id
        and c.owner_id = private.current_bower_user_id()
    )
  );

drop policy if exists "Users can view their own properties" on public.properties;
drop policy if exists properties_select_own_authenticated on public.properties;
create policy properties_select_own_authenticated
  on public.properties for select to authenticated
  using (user_id = private.current_bower_user_id());

-- Attach each property to exactly one canonical workspace while retaining the
-- legacy user_id/company_id columns for compatibility with existing modules.
alter table public.properties
  add column if not exists workspace_id uuid references public.workspaces(id) on delete restrict;

update public.properties p
set workspace_id = case
  when p.company_id is not null then (
    select w.id from public.workspaces w
    where w.workspace_type = 'company' and w.company_id = p.company_id
  )
  else (
    select w.id from public.workspaces w
    where w.workspace_type = 'personal' and w.owner_user_id = p.user_id
  )
end
where p.workspace_id is null;

do $block$
begin
  if exists (select 1 from public.properties where workspace_id is null) then
    raise exception 'Workspace backfill incomplete: one or more properties could not be mapped';
  end if;
end;
$block$;

-- The property backfill queues foreign-key trigger events, and PostgreSQL does
-- not allow ALTER TABLE in the same transaction as pending trigger events.
-- Commit the validated backfill, then tighten the constraint in a fresh transaction.
commit;
begin;

alter table public.properties
  alter column workspace_id set not null;

create index if not exists properties_workspace_id_idx
  on public.properties(workspace_id);

-- Properties are now authorized through their canonical workspace. The
-- legacy user_id/company_id columns remain for compatibility and audit, but
-- they no longer decide workspace-level read/write access.
drop policy if exists "Users can view their own properties" on public.properties;
drop policy if exists properties_select_own_authenticated on public.properties;
drop policy if exists properties_select_company on public.properties;
drop policy if exists properties_workspace_select on public.properties;
drop policy if exists properties_select_relationship_access on public.properties;
drop policy if exists properties_insert_workspace on public.properties;
drop policy if exists properties_update_workspace on public.properties;
drop policy if exists properties_delete_workspace on public.properties;
drop policy if exists properties_select_workspace_member on public.properties;
drop policy if exists properties_insert_workspace_member on public.properties;
drop policy if exists properties_update_workspace_manager on public.properties;
drop policy if exists properties_delete_workspace_manager on public.properties;

create policy properties_select_workspace_member
  on public.properties for select to authenticated
  using (
    private.is_workspace_member(workspace_id)
    or public.can_access_property(id)
  );

create policy properties_insert_workspace_member
  on public.properties for insert to authenticated
  with check (
    user_id = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
  );

create policy properties_update_workspace_manager
  on public.properties for update to authenticated
  using (private.can_manage_workspace_properties(workspace_id))
  with check (private.can_manage_workspace_properties(workspace_id));

create policy properties_delete_workspace_manager
  on public.properties for delete to authenticated
  using (private.can_manage_workspace_properties(workspace_id));

create or replace function private.assign_property_workspace()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_workspace_id uuid;
begin
  if new.company_id is not null then
    select w.id into v_workspace_id
    from public.workspaces w
    where w.workspace_type = 'company' and w.company_id = new.company_id;
  else
    select w.id into v_workspace_id
    from public.workspaces w
    where w.workspace_type = 'personal' and w.owner_user_id = new.user_id;
  end if;

  if v_workspace_id is null then
    raise exception 'No canonical workspace exists for this property owner';
  end if;

  new.workspace_id := v_workspace_id;
  return new;
end;
$function$;

revoke all on function private.assign_property_workspace() from public, anon, authenticated;
drop trigger if exists assign_property_workspace_before_write on public.properties;
create trigger assign_property_workspace_before_write
  before insert or update of user_id, company_id, workspace_id on public.properties
  for each row execute function private.assign_property_workspace();

comment on table public.workspaces is
  'Canonical personal and company ownership boundary for Bower customer data.';
comment on table public.workspace_memberships is
  'Authoritative workspace membership. Only accepted active memberships grant access.';
comment on column public.properties.workspace_id is
  'Canonical workspace owner; user_id and company_id remain compatibility references.';

commit;

notify pgrst, 'reload schema';
