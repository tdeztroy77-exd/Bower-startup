-- ============================================================
-- 27-company-platform.sql
-- The company platform: allocation, accountability and the
-- ClickUp layer's foundation.
--
-- Depends on 26-company-directory.sql (it uses company_role /
-- is_company_member / is_company_admin, and the team_members
-- profile columns added there). Apply 26 first.
--
-- What this adds:
--   1. team_members      -- capacity, who reports to whom
--   2. landlord_assignments -- who is responsible for which landlord
--   3. properties / tenants / maintenance_requests
--                        -- company scope + a responsible person
--   4. company_tasks    -- the work engine the allocations hang off
--   5. notifications    -- an actor and an audience, so the feed can
--                        be an activity stream instead of a list
--
-- The idea: a landlord under management is not a row on a report.
-- It is a portfolio somebody is answerable for, with a workload
-- that can be balanced and a phone number that reaches the right
-- person.
--
-- Idempotent: safe to re-run.
-- ============================================================

-- ------------------------------------------------------------
-- 1. team_members: capacity and reporting line
-- ------------------------------------------------------------
-- capacity_units is how many units a person is expected to carry.
-- It is a ceiling, not a target -- the allocation board uses it to
-- show when somebody is over capacity and to suggest a rebalance.
--
-- NULL means 'not set', and the app falls back to a default rather
-- than treating the person as incapable.
alter table public.team_members
  add column if not exists capacity_units integer,
  add column if not exists manager_member_id uuid,
  add column if not exists employment_type text,
  add column if not exists started_at date,
  add column if not exists invited_by uuid;

create index if not exists team_members_manager_idx
  on public.team_members (manager_member_id);

-- A reporting line must point at somebody in the same company.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'team_members_manager_fk'
  ) then
    alter table public.team_members
      add constraint team_members_manager_fk
      foreign key (manager_member_id) references public.team_members(id) on delete set null;
  end if;
end $$;

-- Repair legacy installations where managed_landlords existed before
-- this module and CREATE TABLE IF NOT EXISTS therefore did not add its id.
-- The unique index also makes the column a valid foreign-key target.
alter table public.managed_landlords
  add column if not exists id uuid;

update public.managed_landlords
set id = gen_random_uuid()
where id is null;

alter table public.managed_landlords
  alter column id set default gen_random_uuid(),
  alter column id set not null;

create unique index if not exists managed_landlords_id_uidx
  on public.managed_landlords (id);

-- ------------------------------------------------------------
-- 2. landlord_assignments: who is answerable for which landlord
-- ------------------------------------------------------------
-- Two roles:
--   lead    -- the account manager. Carries the landlord's units on
--             their workload, and is the one answerable for it.
--   support -- helps on a landlord without carrying its units.
--
-- A landlord has at most one lead. That is enforced by a partial
-- unique index rather than by application code, so a race between
-- two admins cannot produce two leads.
create table if not exists public.landlord_assignments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  landlord_id uuid not null references public.managed_landlords(id) on delete cascade,
  member_id uuid not null references public.team_members(id) on delete cascade,
  role text not null default 'lead' check (role in ('lead', 'support')),
  note text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists landlord_assignments_company_idx
  on public.landlord_assignments (company_id);
create index if not exists landlord_assignments_landlord_idx
  on public.landlord_assignments (landlord_id);
create index if not exists landlord_assignments_member_idx
  on public.landlord_assignments (member_id);

create unique index if not exists landlord_assignments_lead_unique
  on public.landlord_assignments (landlord_id) where role = 'lead';

alter table public.landlord_assignments enable row level security;

drop policy if exists "landlord_assignments_select_company" on public.landlord_assignments;
create policy "landlord_assignments_select_company" on public.landlord_assignments
  for select using (public.is_company_member(company_id, auth.uid()));

drop policy if exists "landlord_assignments_modify_admin" on public.landlord_assignments;
create policy "landlord_assignments_modify_admin" on public.landlord_assignments
  for all using (public.is_company_admin(company_id))
  with check (public.is_company_admin(company_id));

-- ------------------------------------------------------------
-- 3. managed_landlords: the responsible person, denormalised
-- ------------------------------------------------------------
-- The assignments table is the source of truth. This column is a
-- convenience pointer kept in step by the application, so the
-- landlord list can be read without a join and sorted by owner.
alter table public.managed_landlords
  add column if not exists lead_member_id uuid,
  add column if not exists contact_role text;

create index if not exists managed_landlords_lead_idx
  on public.managed_landlords (lead_member_id);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'managed_landlords_lead_fk'
  ) then
    alter table public.managed_landlords
      add constraint managed_landlords_lead_fk
      foreign key (lead_member_id) references public.team_members(id) on delete set null;
  end if;
end $$;

-- The old free-text manager column is superseded by the assignment.
-- It stays in place (data, not schema) but stops being the answer.
comment on column public.managed_landlords.manager is
  'Free-text manager name. Superseded by landlord_assignments; kept for the legacy read path.';

-- ------------------------------------------------------------
-- 4. The rest of the platform gets company scope + an owner
-- ------------------------------------------------------------
-- Everything in Bower is scoped by user_id, which means an agency
-- owner holds the portfolio and every other team member holds
-- nothing. That is the single-user assumption the company section
-- exists to break.
--
-- These columns give the operational tables a company and a
-- responsible person. Writes stay owner-only; READS are widened so
-- a member can see the portfolio they are answerable for.
alter table public.properties
  add column if not exists company_id uuid references public.companies(id) on delete set null,
  add column if not exists assigned_member_id uuid references public.team_members(id) on delete set null;

alter table public.tenants
  add column if not exists company_id uuid references public.companies(id) on delete set null,
  add column if not exists assigned_member_id uuid references public.team_members(id) on delete set null;

alter table public.maintenance_requests
  add column if not exists company_id uuid references public.companies(id) on delete set null,
  add column if not exists assigned_member_id uuid references public.team_members(id) on delete set null,
  -- Who is responsible for the COST of this work, which is a
  -- different question from who is doing it.
  add column if not exists responsibility text default 'company'
    check (responsibility in ('company', 'tenant', 'landlord')),
  add column if not exists responsibility_note text;

create index if not exists properties_company_idx on public.properties (company_id);
create index if not exists properties_assigned_idx on public.properties (assigned_member_id);
create index if not exists tenants_company_idx on public.tenants (company_id);
create index if not exists tenants_assigned_idx on public.tenants (assigned_member_id);
create index if not exists maintenance_company_idx on public.maintenance_requests (company_id);
create index if not exists maintenance_assigned_idx on public.maintenance_requests (assigned_member_id);

-- Backfill: anything owned by somebody who owns a company belongs to
-- that company. Run every time -- it is cheap and it catches rows
-- created before the column existed.
update public.properties p
set company_id = c.id
from public.companies c
where p.company_id is null and c.owner_id = p.user_id;

update public.tenants t
set company_id = c.id
from public.companies c
where t.company_id is null and c.owner_id = t.user_id;

update public.maintenance_requests m
set company_id = c.id
from public.companies c
where m.company_id is null and c.owner_id = m.user_id;

-- A member can now READ the portfolio of their own company.
-- Writes stay with the owner and the admins -- reading the portfolio
-- and changing it are different permissions.
drop policy if exists "properties_select_company" on public.properties;
create policy "properties_select_company" on public.properties
  for select using (public.is_company_member(company_id, auth.uid()));

drop policy if exists "tenants_select_company" on public.tenants;
create policy "tenants_select_company" on public.tenants
  for select using (public.is_company_member(company_id, auth.uid()));

drop policy if exists "maintenance_requests_select_company" on public.maintenance_requests;
create policy "maintenance_requests_select_company" on public.maintenance_requests
  for select using (public.is_company_member(company_id, auth.uid()));

-- ------------------------------------------------------------
-- 5. company_tasks: the work engine
-- ------------------------------------------------------------
-- A task is a unit of work with an owner and a due date. It can
-- point at a landlord (this portfolio is overdue) or a property (this
-- unit's inspection is due). This is the table the allocation
-- board's 'what is actually on their plate' column reads.
create table if not exists public.company_tasks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  title text not null,
  description text,
  status text not null default 'open'
    check (status in ('open', 'in_progress', 'blocked', 'done', 'cancelled')),
  priority text not null default 'normal'
    check (priority in ('low', 'normal', 'high', 'urgent')),
  assignee_member_id uuid references public.team_members(id) on delete set null,
  landlord_id uuid references public.managed_landlords(id) on delete set null,
  property_id uuid references public.properties(id) on delete set null,
  due_at timestamptz,
  created_by uuid,
  created_by_name text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists company_tasks_company_idx
  on public.company_tasks (company_id, status, due_at);
create index if not exists company_tasks_assignee_idx
  on public.company_tasks (assignee_member_id);

alter table public.company_tasks enable row level security;

drop policy if exists "company_tasks_select_company" on public.company_tasks;
create policy "company_tasks_select_company" on public.company_tasks
  for select using (public.is_company_member(company_id, auth.uid()));

drop policy if exists "company_tasks_modify_company" on public.company_tasks;
create policy "company_tasks_modify_company" on public.company_tasks
  for all using (public.is_company_member(company_id, auth.uid()))
  with check (public.is_company_member(company_id, auth.uid()));

-- ------------------------------------------------------------
-- 6. notifications: an actor and an audience
-- ------------------------------------------------------------
-- The old feed was a title and a message. That is what makes it
-- read as generic: nothing in the row says WHO did it or WHO it is
-- for. actor_name names the person, audience says whether the row
-- is for one person or for the whole company.
alter table public.notifications
  add column if not exists actor_user_id uuid,
  add column if not exists actor_name text,
  add column if not exists entity_type text,
  add column if not exists entity_id uuid,
  add column if not exists audience text not null default 'direct';

create index if not exists notifications_company_idx
  on public.notifications (company_id, created_at desc);

-- Company-wide notices are readable by the company; direct notices
-- stay readable only by their recipient.
drop policy if exists "notifications_select_company" on public.notifications;
create policy "notifications_select_company" on public.notifications
  for select using (
    audience = 'company' and public.is_company_member(company_id, auth.uid())
  );

notify pgrst, 'reload schema';
