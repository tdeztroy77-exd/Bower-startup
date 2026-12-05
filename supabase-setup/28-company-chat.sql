-- ------------------------------------------------------------
-- 28-company-chat.sql
-- ------------------------------------------------------------
-- Chat: channels, messages, read cursors.
--
-- Depends on 26-company-directory.sql, which creates the
-- company_role / is_company_member / is_company_admin helpers, and
-- on 10-operations-module.sql, which creates managed_landlords.
-- Apply it AFTER both.
--
-- THE SHAPE OF IT
--   company_channels      one conversation. kind 'company' for the
--                         three a workspace starts with, 'landlord'
--                         for the one each landlord gets.
--   company_messages      what was said. company_id is denormalised
--                         onto the row so the RLS check is a single
--                         predicate, the way company_events does it.
--   company_channel_reads one cursor per member per channel. Unread
--                         is DERIVED from the cursor, never counted --
--                         a counter has to be kept in step with the
--                         messages by every writer, and the day one
--                         writer forgets is a badge that never
--                         clears.
--
-- Messages are never deleted outright. deleted_at marks a removed
-- message and the row stays: in a property dispute an erasure is
-- worse than a blank.
-- ------------------------------------------------------------

create table if not exists public.company_channels (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  slug text not null,
  name text not null,
  description text,
  kind text not null default 'company'
    check (kind in ('company','landlord')),
  landlord_id uuid references public.managed_landlords(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, slug)
);

create index if not exists company_channels_company_idx
  on public.company_channels (company_id, created_at);

create index if not exists company_channels_landlord_idx
  on public.company_channels (landlord_id)
  where landlord_id is not null;

create table if not exists public.company_messages (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  channel_id uuid not null references public.company_channels(id) on delete cascade,
  author_member_id uuid references public.team_members(id) on delete set null,
  author_user_id uuid references auth.users(id) on delete set null,
  author_name text not null,
  body text not null check (char_length(body) between 1 and 4000),
  mention_member_ids uuid[] not null default '{}',
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists company_messages_channel_idx
  on public.company_messages (channel_id, created_at desc);

create index if not exists company_messages_company_idx
  on public.company_messages (company_id, created_at desc);

create index if not exists company_messages_mentions_idx
  on public.company_messages using gin (mention_member_ids);

create table if not exists public.company_channel_reads (
  channel_id uuid not null references public.company_channels(id) on delete cascade,
  member_id uuid not null references public.team_members(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (channel_id, member_id)
);

-- ------------------------------------------------------------
-- 1. Helper: the caller's own member row
-- ------------------------------------------------------------
-- A SECURITY DEFINER helper, like the ones patch 26 creates. A
-- policy that reaches into team_members directly would be evaluated
-- under team_members' own policies; this one is not.

create or replace function public.company_member_id(
  p_company_id uuid,
  p_user uuid default auth.uid()
)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select m.id from public.team_members m
  where m.company_id = p_company_id
    and m.user_id = p_user
    and m.status = 'active'
  limit 1;
$$;

revoke execute on function public.company_member_id(uuid, uuid) from public;
revoke execute on function public.company_member_id(uuid, uuid) from anon;
grant execute on function public.company_member_id(uuid, uuid) to authenticated, service_role;

-- ------------------------------------------------------------
-- 2. Row level security
-- ------------------------------------------------------------
alter table public.company_channels enable row level security;
alter table public.company_messages enable row level security;
alter table public.company_channel_reads enable row level security;

drop policy if exists "channels_select_member" on public.company_channels;
create policy "channels_select_member" on public.company_channels
  for select using (public.is_company_member(company_id, auth.uid()));

drop policy if exists "channels_insert_admin" on public.company_channels;
create policy "channels_insert_admin" on public.company_channels
  for insert with check (
    public.company_role(company_id, auth.uid()) in ('admin','manager')
  );

drop policy if exists "channels_update_admin" on public.company_channels;
create policy "channels_update_admin" on public.company_channels
  for update using (
    public.company_role(company_id, auth.uid()) in ('admin','manager')
  ) with check (
    public.company_role(company_id, auth.uid()) in ('admin','manager')
  );

drop policy if exists "channels_delete_admin" on public.company_channels;
create policy "channels_delete_admin" on public.company_channels
  for delete using (public.company_role(company_id, auth.uid()) = 'admin');

drop policy if exists "messages_select_member" on public.company_messages;
create policy "messages_select_member" on public.company_messages
  for select using (public.is_company_member(company_id, auth.uid()));

-- Every non-viewer may post. The archived check is the route's job:
-- it needs the channel row, which the policy does not read.
drop policy if exists "messages_insert_poster" on public.company_messages;
create policy "messages_insert_poster" on public.company_messages
  for insert with check (
    public.company_role(company_id, auth.uid())
      in ('admin','manager','agent','accountant')
  );

drop policy if exists "messages_update_author" on public.company_messages;
create policy "messages_update_author" on public.company_messages
  for update using (author_user_id = auth.uid())
  with check (author_user_id = auth.uid());

drop policy if exists "messages_delete_author_or_admin" on public.company_messages;
create policy "messages_delete_author_or_admin" on public.company_messages
  for delete using (
    author_user_id = auth.uid()
    or public.company_role(company_id, auth.uid()) = 'admin'
  );

drop policy if exists "reads_select_own" on public.company_channel_reads;
create policy "reads_select_own" on public.company_channel_reads
  for select using (
    member_id = public.company_member_id(
      (select company_id from public.company_channels where id = channel_id),
      auth.uid()
    )
  );

drop policy if exists "reads_write_own" on public.company_channel_reads;
create policy "reads_write_own" on public.company_channel_reads
  for insert with check (
    member_id = public.company_member_id(
      (select company_id from public.company_channels where id = channel_id),
      auth.uid()
    )
  );

drop policy if exists "reads_update_own" on public.company_channel_reads;
create policy "reads_update_own" on public.company_channel_reads
  for update using (
    member_id = public.company_member_id(
      (select company_id from public.company_channels where id = channel_id),
      auth.uid()
    )
  ) with check (
    member_id = public.company_member_id(
      (select company_id from public.company_channels where id = channel_id),
      auth.uid()
    )
  );

-- ------------------------------------------------------------
-- 3. A landlord gets a channel
-- ------------------------------------------------------------
-- A TRIGGER, not the app. The landlord can arrive through a route, an
-- an import, a backfill -- and the channel has to exist every time.
-- The conversation outlives the landlord: offboarding archives the
-- channel rather than deleting it.

create or replace function public.sync_landlord_channel()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    -- A landlord who is deleted and later created again with the same
    -- slug finds the channel their predecessor used. The conflict
    -- clause revives it -- archived and unlinked -- rather than
    -- leaving the conversation orphaned behind a slug that is taken.
    insert into public.company_channels
      (company_id, slug, name, kind, landlord_id)
    values
      (new.company_id, 'landlord-' || new.slug, new.name, 'landlord', new.id)
    on conflict (company_id, slug) do update
       set landlord_id = excluded.landlord_id,
           name = excluded.name,
           is_archived = false,
           updated_at = now()
     where company_channels.is_archived
       and company_channels.landlord_id is null;
  elsif tg_op = 'UPDATE' then
    -- Offboarding is how a landlord goes: the row stays, the status
    -- changes. That closes the conversation, it does not end it.
    if new.status = 'offboarded' and old.status is distinct from 'offboarded' then
      update public.company_channels
         set is_archived = true, landlord_id = null, updated_at = now()
       where landlord_id = new.id;
    else
      update public.company_channels
         set name = new.name, updated_at = now()
       where landlord_id = new.id;
    end if;
  elsif tg_op = 'DELETE' then
    update public.company_channels
       set is_archived = true, landlord_id = null, updated_at = now()
     where landlord_id = old.id;
  end if;
  return new;
end;
$$;

drop trigger if exists managed_landlords_channel on public.managed_landlords;
create trigger managed_landlords_channel
  after insert or update of name, status or delete on public.managed_landlords
  for each row execute function public.sync_landlord_channel();

-- Backfill: the landlords that were already on the register.
insert into public.company_channels
  (company_id, slug, name, kind, landlord_id)
select l.company_id, 'landlord-' || l.slug, l.name, 'landlord', l.id
  from public.managed_landlords l
 where not exists (
   select 1 from public.company_channels c
    where c.company_id = l.company_id and c.landlord_id = l.id
 );

-- ------------------------------------------------------------
-- 4. Unread counts in one round trip
-- ------------------------------------------------------------
-- Counting unread per channel with one query per channel is a round
-- trip per channel on every page load. This returns the whole map.
-- SECURITY DEFINER because it has to look across the member's own
-- cursors; the membership check at the bottom is what makes it safe.

create or replace function public.company_unread_counts(p_company_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_object_agg(c.id::text, counts.n), '{}'::jsonb)
  from public.company_channels c
  join lateral (
    select count(*)::int as n
    from public.company_messages m
    left join public.company_channel_reads r
      on r.channel_id = c.id
     and r.member_id = (
       select id from public.team_members
        where user_id = auth.uid() and company_id = c.company_id
          and status = 'active' limit 1
     )
    where m.channel_id = c.id
      and m.deleted_at is null
      and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)
  ) counts on true
  where c.company_id = p_company_id
    and public.is_company_member(p_company_id, auth.uid());
$$;

revoke execute on function public.company_unread_counts(uuid) from public;
revoke execute on function public.company_unread_counts(uuid) from anon;
grant execute on function public.company_unread_counts(uuid) to authenticated, service_role;

-- ------------------------------------------------------------
-- 5. Live updates
-- ------------------------------------------------------------
-- Realtime Postgres Changes honours this table's RLS: a row is only
-- sent to a subscriber whose role can read it. The table therefore
-- has to be in the publication, or the subscription is refused.

do $$
begin
  alter publication supabase_realtime add table public.company_messages;
exception when duplicate_object then
  raise notice 'public.company_messages is already in supabase_realtime';
end $$;

-- Make PostgREST pick up the new tables, columns and functions without
-- waiting for its schema cache to expire on its own.
notify pgrst, 'reload schema';
