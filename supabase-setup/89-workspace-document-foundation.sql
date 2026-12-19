-- 89-workspace-document-foundation.sql
-- Workspace-owned documents, immutable versions, customer-created templates,
-- categories, delivery history and workspace document settings.
--
-- This migration deliberately does not seed Bower templates or categories.
-- Existing customer documents and Storage objects are retained.

begin;

do $preflight$
begin
  if to_regclass('public.workspaces') is null
     or to_regclass('public.workspace_memberships') is null then
    raise exception 'Canonical workspace migration 82 must be applied before document migration 89';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'properties' and column_name = 'workspace_id'
  ) then
    raise exception 'Properties workspace ownership is required before document migration 89';
  end if;

  if not exists (select 1 from storage.buckets where id = 'documents') then
    raise exception 'The private documents Storage bucket must exist before document migration 89';
  end if;

  if exists (
    select 1
    from public.documents d
    join public.property_units u on u.id = d.unit_id
    where d.property_id is not null and u.property_id <> d.property_id
  ) then
    raise exception 'Document unit/property relationships conflict; reconcile them before migration';
  end if;

  if exists (
    select 1
    from public.documents d
    join public.property_management_arrangements a on a.id = d.management_arrangement_id
    where d.property_id is not null and a.property_id <> d.property_id
  ) then
    raise exception 'Document management/property relationships conflict; reconcile them before migration';
  end if;

  if exists (
    select 1
    from public.documents d
    join public.tenants t on t.id = d.tenant_id
    where d.property_id is not null
      and t.property_id is not null
      and t.property_id <> d.property_id
  ) then
    raise exception 'Document tenant/property relationships conflict; reconcile them before migration';
  end if;

  if exists (select 1 from public.documents where nullif(btrim(file_url), '') is null) then
    raise exception 'A document has an empty Storage reference; reconcile it before migration';
  end if;

  if exists (
    select 1
    from public.documents
    where file_url ~* '^https?://'
      and position('/storage/v1/object/public/documents/' in file_url) = 0
      and position('/storage/v1/object/sign/documents/' in file_url) = 0
  ) then
    raise exception 'A legacy document URL cannot be mapped to the private documents bucket';
  end if;
end;
$preflight$;

alter table public.documents
  add column if not exists workspace_id uuid,
  add column if not exists category_id uuid,
  add column if not exists current_version_id uuid,
  add column if not exists deleted_at timestamptz;

-- Existing documents inherit the workspace of their strongest property
-- relationship. Unattached documents remain in their creator's personal
-- workspace. No owner or workspace is inferred from a portfolio.
update public.documents d
set workspace_id = coalesce(
  (select p.workspace_id from public.properties p where p.id = d.property_id),
  (select p.workspace_id
     from public.property_units u
     join public.properties p on p.id = u.property_id
    where u.id = d.unit_id),
  (select p.workspace_id
     from public.property_management_arrangements a
     join public.properties p on p.id = a.property_id
    where a.id = d.management_arrangement_id),
  (select p.workspace_id
     from public.tenants t
     join public.properties p on p.id = t.property_id
    where t.id = d.tenant_id),
  (select w.id
     from public.workspaces w
    where w.workspace_type = 'personal'
      and w.owner_user_id = d.user_id)
)
where d.workspace_id is null;

do $backfill_guard$
begin
  if exists (select 1 from public.documents where workspace_id is null) then
    raise exception 'Document workspace backfill incomplete; resolve orphaned records before migration';
  end if;

  if exists (
    select 1
    from public.documents d
    where not exists (
      select 1
      from public.workspace_memberships wm
      where wm.workspace_id = d.workspace_id
        and wm.user_id = d.user_id
        and wm.status = 'active'
        and wm.accepted_at is not null
    )
  ) then
    raise exception 'A document creator is not an active member of the resolved workspace; reconcile access before migration';
  end if;
end;
$backfill_guard$;

alter table public.documents
  alter column workspace_id set not null,
  alter column type drop not null;

alter table public.documents
  drop constraint if exists documents_type_check;

do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.documents'::regclass
      and conname = 'documents_workspace_id_id_unique'
  ) then
    alter table public.documents
      add constraint documents_workspace_id_id_unique unique (workspace_id, id);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.documents'::regclass
      and conname = 'documents_category_or_legacy_type_check'
  ) then
    alter table public.documents
      add constraint documents_category_or_legacy_type_check
      check (category_id is not null or nullif(btrim(type), '') is not null);
  end if;
end;
$constraints$;

create table if not exists public.document_categories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text,
  color text,
  created_by uuid not null references auth.users(id) on delete restrict,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint document_categories_workspace_id_id_unique unique (workspace_id, id)
);

create unique index if not exists document_categories_workspace_name_uidx
  on public.document_categories(workspace_id, lower(name));

create table if not exists public.document_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  document_id uuid not null,
  version_number integer not null check (version_number > 0),
  content_format text,
  content_ciphertext text check (
    content_ciphertext is null
    or (content_format is not null and content_ciphertext ~ '^v[0-9A-Za-z_-]+:')
  ),
  content_schema_version integer not null default 1 check (content_schema_version > 0),
  storage_bucket text check (storage_bucket is null or storage_bucket = 'documents'),
  storage_path text check (
    storage_path is null
    or (
      storage_path <> ''
      and left(storage_path, 1) <> '/'
      and position('..' in storage_path) = 0
    )
  ),
  original_file_name text,
  mime_type text,
  file_size bigint check (file_size is null or file_size >= 0),
  checksum_sha256 text check (
    checksum_sha256 is null or checksum_sha256 ~ '^[0-9a-f]{64}
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  constraint document_versions_workspace_id_id_unique unique (workspace_id, id),
  constraint document_versions_document_number_unique unique (document_id, version_number),
  constraint document_versions_document_workspace_fk
    foreign key (workspace_id, document_id)
    references public.documents(workspace_id, id) on delete restrict,
  constraint document_versions_storage_object_unique unique (storage_bucket, storage_path)
);

-- Preserve every existing uploaded file as version 1. This is a metadata
-- migration only; it does not move or delete any Storage object.
insert into public.document_versions (
  workspace_id, document_id, version_number, storage_bucket, storage_path,
  original_file_name, mime_type, file_size, created_by, created_at
)
select
  d.workspace_id,
  d.id,
  1,
  'documents',
  case
    when position('/storage/v1/object/public/documents/' in d.file_url) > 0
      then split_part(split_part(d.file_url, '/storage/v1/object/public/documents/', 2), '?', 1)
    when position('/storage/v1/object/sign/documents/' in d.file_url) > 0
      then split_part(split_part(d.file_url, '/storage/v1/object/sign/documents/', 2), '?', 1)
    else ltrim(split_part(d.file_url, '?', 1), '/')
  end,
  coalesce(nullif(d.name, ''), 'document'),
  d.mime_type,
  d.file_size,
  d.user_id,
  coalesce(d.created_at, now())
from public.documents d
where d.file_url is not null
on conflict (document_id, version_number) do nothing;

update public.documents d
set current_version_id = v.id
from public.document_versions v
where v.document_id = d.id
  and v.workspace_id = d.workspace_id
  and v.version_number = 1
  and d.current_version_id is null;

create table if not exists public.document_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  description text,
  current_version_id uuid,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint document_templates_workspace_id_id_unique unique (workspace_id, id)
);

create unique index if not exists document_templates_workspace_name_uidx
  on public.document_templates(workspace_id, lower(name))
  where archived_at is null;

create table if not exists public.document_template_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  template_id uuid not null,
  version_number integer not null check (version_number > 0),
  content_format text not null check (char_length(btrim(content_format)) between 1 and 80),
  content_ciphertext text not null check (content_ciphertext ~ '^v[0-9A-Za-z_-]+:'),
  variable_schema jsonb not null default '[]'::jsonb,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint document_template_versions_workspace_id_id_unique unique (workspace_id, id),
  constraint document_template_versions_template_pointer_unique unique (workspace_id, template_id, id),
  constraint document_template_versions_number_unique unique (template_id, version_number),
  constraint document_template_versions_template_workspace_fk
    foreign key (workspace_id, template_id)
    references public.document_templates(workspace_id, id) on delete restrict
);

do $template_fk$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.document_templates'::regclass
      and conname = 'document_templates_current_version_workspace_fk'
  ) then
    alter table public.document_templates
      add constraint document_templates_current_version_workspace_fk
      foreign key (workspace_id, id, current_version_id)
      references public.document_template_versions(workspace_id, template_id, id)
      on delete restrict;
  end if;
end;
$template_fk$;

create table if not exists public.document_deliveries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  document_id uuid not null,
  document_version_id uuid not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  recipient_user_id uuid references auth.users(id) on delete set null,
  recipient_name text,
  recipient_email text,
  channel text not null check (char_length(btrim(channel)) between 1 and 80),
  delivery_format text,
  status text not null default 'queued'
    check (status in ('queued', 'sending', 'sent', 'delivered', 'opened', 'failed', 'cancelled')),
  subject text,
  message text,
  provider text,
  provider_message_id text,
  failure_reason text,
  metadata jsonb not null default '{}'::jsonb,
  queued_at timestamptz not null default now(),
  sent_at timestamptz,
  delivered_at timestamptz,
  opened_at timestamptz,
  failed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint document_deliveries_document_workspace_fk
    foreign key (workspace_id, document_id)
    references public.documents(workspace_id, id) on delete restrict,
  constraint document_deliveries_version_workspace_fk
    foreign key (workspace_id, document_version_id)
    references public.document_versions(workspace_id, id) on delete restrict
);

create index if not exists document_deliveries_workspace_created_idx
  on public.document_deliveries(workspace_id, created_at desc);

create index if not exists document_deliveries_document_created_idx
  on public.document_deliveries(document_id, created_at desc);

create table if not exists public.workspace_document_settings (
  workspace_id uuid primary key references public.workspaces(id) on delete restrict,
  max_upload_bytes bigint not null check (max_upload_bytes > 0),
  allowed_mime_types text[] not null default '{}'::text[],
  export_formats text[] not null default '{}'::text[],
  default_export_format text,
  retention_days integer check (retention_days is null or retention_days >= 0),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Initial settings are derived from the existing private Storage bucket, not
-- from a hard-coded document catalogue. No template or category rows are seeded.
insert into public.workspace_document_settings (
  workspace_id, max_upload_bytes, allowed_mime_types
)
select
  w.id,
  coalesce(b.file_size_limit, 10485760),
  coalesce(b.allowed_mime_types, '{}'::text[])
from public.workspaces w
left join storage.buckets b on b.id = 'documents'
on conflict (workspace_id) do nothing;

-- Retain customer-defined legacy labels by converting their existing values
-- into workspace-owned category rows. No Bower preset labels are inserted.
insert into public.document_categories (workspace_id, name, created_by)
select
  d.workspace_id,
  min(btrim(d.type)),
  (array_agg(d.user_id))[1]
from public.documents d
where nullif(btrim(d.type), '') is not null
group by d.workspace_id, lower(btrim(d.type))
on conflict do nothing;

update public.documents d
set category_id = c.id
from public.document_categories c
where c.workspace_id = d.workspace_id
  and lower(c.name) = lower(btrim(d.type))
  and d.category_id is null;

do $document_fk$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.documents'::regclass
      and conname = 'documents_category_workspace_fk'
  ) then
    alter table public.documents
      add constraint documents_category_workspace_fk
      foreign key (workspace_id, category_id)
      references public.document_categories(workspace_id, id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.documents'::regclass
      and conname = 'documents_current_version_workspace_fk'
  ) then
    alter table public.documents
      add constraint documents_current_version_workspace_fk
      foreign key (workspace_id, current_version_id)
      references public.document_versions(workspace_id, id)
      on delete restrict;
  end if;
end;
$document_fk$;

-- New documents must explicitly belong to a workspace. Property, unit,
-- tenant, management agreement and category references must all resolve
-- inside that same workspace. Workspace ownership and creator identity cannot
-- be silently reassigned by an ordinary update.
create or replace function private.guard_document_workspace_context()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_service_role boolean := coalesce(auth.jwt() ->> 'role', '') = 'service_role';
begin
  if new.workspace_id is null then
    raise exception 'document_workspace_required' using errcode = '23502';
  end if;

  if tg_op = 'UPDATE' then
    if new.workspace_id is distinct from old.workspace_id
       or new.user_id is distinct from old.user_id then
      raise exception 'document_workspace_and_creator_are_immutable' using errcode = '42501';
    end if;
  elsif not v_service_role
        and new.user_id is distinct from private.current_bower_user_id() then
    raise exception 'document_creator_must_match_authenticated_user' using errcode = '42501';
  end if;

  if new.property_id is not null and not exists (
    select 1 from public.properties p
    where p.id = new.property_id and p.workspace_id = new.workspace_id
  ) then
    raise exception 'document_property_must_belong_to_workspace' using errcode = '23503';
  end if;

  if new.unit_id is not null and not exists (
    select 1
    from public.property_units u
    join public.properties p on p.id = u.property_id
    where u.id = new.unit_id
      and p.workspace_id = new.workspace_id
      and (new.property_id is null or u.property_id = new.property_id)
  ) then
    raise exception 'document_unit_must_belong_to_workspace_property' using errcode = '23503';
  end if;

  if new.tenant_id is not null and not exists (
    select 1
    from public.tenants t
    join public.properties p on p.id = t.property_id
    where t.id = new.tenant_id
      and p.workspace_id = new.workspace_id
      and (new.property_id is null or t.property_id = new.property_id)
  ) then
    raise exception 'document_tenant_must_belong_to_workspace_property' using errcode = '23503';
  end if;

  if new.management_arrangement_id is not null and not exists (
    select 1
    from public.property_management_arrangements a
    join public.properties p on p.id = a.property_id
    where a.id = new.management_arrangement_id
      and p.workspace_id = new.workspace_id
      and (new.property_id is null or a.property_id = new.property_id)
  ) then
    raise exception 'document_management_arrangement_must_belong_to_workspace_property' using errcode = '23503';
  end if;

  if new.category_id is not null and not exists (
    select 1 from public.document_categories c
    where c.id = new.category_id and c.workspace_id = new.workspace_id
      and c.archived_at is null
  ) then
    raise exception 'document_category_must_be_active_in_workspace' using errcode = '23503';
  end if;

  if new.current_version_id is not null and not exists (
    select 1 from public.document_versions v
    where v.id = new.current_version_id
      and v.workspace_id = new.workspace_id
      and v.document_id = new.id
  ) then
    raise exception 'current_document_version_must_belong_to_document' using errcode = '23503';
  end if;

  return new;
end;
$function$;

revoke all on function private.guard_document_workspace_context() from public, anon, authenticated;
drop trigger if exists guard_document_workspace_context_before_write on public.documents;
create trigger guard_document_workspace_context_before_write
  before insert or update on public.documents
  for each row execute function private.guard_document_workspace_context();

create or replace function private.reject_document_revision_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  raise exception 'document_revision_is_immutable' using errcode = '42501';
end;
$function$;

revoke all on function private.reject_document_revision_mutation() from public, anon, authenticated;
drop trigger if exists document_versions_immutable on public.document_versions;
create trigger document_versions_immutable
  before update or delete on public.document_versions
  for each row execute function private.reject_document_revision_mutation();

drop trigger if exists document_template_versions_immutable on public.document_template_versions;
create trigger document_template_versions_immutable
  before update or delete on public.document_template_versions
  for each row execute function private.reject_document_revision_mutation();

create or replace function private.guard_document_version_append()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare v_expected integer;
begin
  perform 1 from public.documents d
   where d.id = new.document_id
     and d.workspace_id = new.workspace_id
     and d.deleted_at is null
   for update;
  if not found then
    raise exception 'document_not_found_or_archived' using errcode = '23503';
  end if;

  select coalesce(max(v.version_number), 0) + 1 into v_expected
    from public.document_versions v where v.document_id = new.document_id;
  if new.version_number <> v_expected then
    raise exception 'document_version_must_be_next_sequential_revision' using errcode = '23514';
  end if;
  return new;
end;
$function$;

revoke all on function private.guard_document_version_append() from public, anon, authenticated;
drop trigger if exists guard_document_version_append_before_insert on public.document_versions;
create trigger guard_document_version_append_before_insert
  before insert on public.document_versions
  for each row execute function private.guard_document_version_append();

create or replace function private.set_document_current_version()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  update public.documents
     set current_version_id = new.id
   where id = new.document_id and workspace_id = new.workspace_id;
  return new;
end;
$function$;

revoke all on function private.set_document_current_version() from public, anon, authenticated;
drop trigger if exists set_document_current_version_after_insert on public.document_versions;
create trigger set_document_current_version_after_insert
  after insert on public.document_versions
  for each row execute function private.set_document_current_version();

create or replace function private.guard_document_template_version_append()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare v_expected integer;
begin
  perform 1 from public.document_templates t
   where t.id = new.template_id
     and t.workspace_id = new.workspace_id
     and t.archived_at is null
   for update;
  if not found then
    raise exception 'document_template_not_found_or_archived' using errcode = '23503';
  end if;

  select coalesce(max(v.version_number), 0) + 1 into v_expected
    from public.document_template_versions v where v.template_id = new.template_id;
  if new.version_number <> v_expected then
    raise exception 'document_template_version_must_be_next_sequential_revision' using errcode = '23514';
  end if;
  return new;
end;
$function$;

revoke all on function private.guard_document_template_version_append() from public, anon, authenticated;
drop trigger if exists guard_document_template_version_append_before_insert on public.document_template_versions;
create trigger guard_document_template_version_append_before_insert
  before insert on public.document_template_versions
  for each row execute function private.guard_document_template_version_append();

create or replace function private.set_document_template_current_version()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  update public.document_templates
     set current_version_id = new.id, updated_at = now()
   where id = new.template_id and workspace_id = new.workspace_id;
  return new;
end;
$function$;

revoke all on function private.set_document_template_current_version() from public, anon, authenticated;
drop trigger if exists set_document_template_current_version_after_insert on public.document_template_versions;
create trigger set_document_template_current_version_after_insert
  after insert on public.document_template_versions
  for each row execute function private.set_document_template_current_version();

create or replace function private.guard_document_template_identity()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if new.workspace_id is distinct from old.workspace_id
     or new.created_by is distinct from old.created_by then
    raise exception 'document_template_workspace_and_creator_are_immutable' using errcode = '42501';
  end if;
  return new;
end;
$function$;

revoke all on function private.guard_document_template_identity() from public, anon, authenticated;
drop trigger if exists guard_document_template_identity_before_update on public.document_templates;
create trigger guard_document_template_identity_before_update
  before update on public.document_templates
  for each row execute function private.guard_document_template_identity();


drop policy if exists "Users can view their own documents" on public.documents;
drop policy if exists "Users can insert their own documents" on public.documents;
drop policy if exists "Users can update their own documents" on public.documents;
drop policy if exists "Users can delete their own documents" on public.documents;
drop policy if exists documents_manage_property_access on public.documents;
drop policy if exists documents_select_property_access on public.documents;

alter table public.documents enable row level security;
alter table public.document_categories enable row level security;
alter table public.document_versions enable row level security;
alter table public.document_templates enable row level security;
alter table public.document_template_versions enable row level security;
alter table public.document_deliveries enable row level security;
alter table public.workspace_document_settings enable row level security;

create policy documents_select_workspace_member
  on public.documents for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy documents_insert_workspace_member
  on public.documents for insert to authenticated
  with check (
    user_id = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
  );

create policy documents_update_workspace_member
  on public.documents for update to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and (user_id = private.current_bower_user_id()
      or private.can_manage_workspace_properties(workspace_id))
  )
  with check (
    private.is_workspace_member(workspace_id)
    and (user_id = private.current_bower_user_id()
      or private.can_manage_workspace_properties(workspace_id))
  );

create policy document_categories_select_workspace_member
  on public.document_categories for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy document_categories_insert_workspace_member
  on public.document_categories for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
  );

create policy document_categories_update_workspace_manager
  on public.document_categories for update to authenticated
  using (private.can_manage_workspace_properties(workspace_id))
  with check (private.can_manage_workspace_properties(workspace_id));

create policy document_versions_select_workspace_member
  on public.document_versions for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy document_versions_insert_document_editor
  on public.document_versions for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and (
      (
        storage_path is null
        and content_ciphertext is not null
        and content_format is not null
      )
      or (
        storage_bucket = 'documents'
        and storage_path like (
          'workspaces/' || workspace_id::text ||
          '/members/' || private.current_bower_user_id()::text ||
          '/documents/' || document_id::text || '/' || id::text || '/%'
        )
      )
    )
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = public.document_versions.workspace_id
        and (d.user_id = private.current_bower_user_id()
          or private.can_manage_workspace_properties(public.document_versions.workspace_id))
        and d.deleted_at is null
    )
  );

create policy document_templates_select_workspace_member
  on public.document_templates for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy document_templates_insert_workspace_member
  on public.document_templates for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
  );

create policy document_templates_update_creator_or_manager
  on public.document_templates for update to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and (created_by = private.current_bower_user_id()
      or private.can_manage_workspace_properties(workspace_id))
  )
  with check (
    private.is_workspace_member(workspace_id)
    and (created_by = private.current_bower_user_id()
      or private.can_manage_workspace_properties(workspace_id))
  );

create policy document_template_versions_select_workspace_member
  on public.document_template_versions for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy document_template_versions_insert_template_editor
  on public.document_template_versions for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and exists (
      select 1 from public.document_templates t
      where t.id = template_id
        and t.workspace_id = public.document_template_versions.workspace_id
        and (t.created_by = private.current_bower_user_id()
          or private.can_manage_workspace_properties(public.document_template_versions.workspace_id))
        and t.archived_at is null
    )
  );

create policy document_deliveries_select_workspace_member
  on public.document_deliveries for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy document_deliveries_insert_workspace_member
  on public.document_deliveries for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = public.document_deliveries.workspace_id
        and d.deleted_at is null
    )
    and exists (
      select 1 from public.document_versions v
      where v.id = document_version_id
        and v.document_id = document_id
        and v.workspace_id = public.document_deliveries.workspace_id
    )
  );

create policy workspace_document_settings_select_member
  on public.workspace_document_settings for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy workspace_document_settings_insert_manager
  on public.workspace_document_settings for insert to authenticated
  with check (private.can_manage_workspace_properties(workspace_id));

create policy workspace_document_settings_update_manager
  on public.workspace_document_settings for update to authenticated
  using (private.can_manage_workspace_properties(workspace_id))
  with check (private.can_manage_workspace_properties(workspace_id));

-- Keep database-managed timestamps consistent for mutable configuration.
create or replace function private.touch_workspace_document_configuration()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

revoke all on function private.touch_workspace_document_configuration() from public, anon, authenticated;
drop trigger if exists touch_document_categories_updated_at on public.document_categories;
create trigger touch_document_categories_updated_at
  before update on public.document_categories
  for each row execute function private.touch_workspace_document_configuration();
drop trigger if exists touch_document_templates_updated_at on public.document_templates;
create trigger touch_document_templates_updated_at
  before update on public.document_templates
  for each row execute function private.touch_workspace_document_configuration();
drop trigger if exists touch_workspace_document_settings_updated_at on public.workspace_document_settings;
create trigger touch_workspace_document_settings_updated_at
  before update on public.workspace_document_settings
  for each row execute function private.touch_workspace_document_configuration();

create or replace function private.provision_workspace_document_settings()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  insert into public.workspace_document_settings (
    workspace_id, max_upload_bytes, allowed_mime_types
  )
  select new.id,
         coalesce(b.file_size_limit, 10485760),
         coalesce(b.allowed_mime_types, '{}'::text[])
  from (select 1) seed
  left join storage.buckets b on b.id = 'documents'
  on conflict (workspace_id) do nothing;
  return new;
end;
$function$;

revoke all on function private.provision_workspace_document_settings() from public, anon, authenticated;
drop trigger if exists provision_workspace_document_settings_after_insert on public.workspaces;
create trigger provision_workspace_document_settings_after_insert
  after insert on public.workspaces
  for each row execute function private.provision_workspace_document_settings();

-- Immutable workspace paths:
-- workspaces/{workspace_id}/members/{user_id}/documents/{document_id}/{version_id}/{file}
-- Existing user-folder Storage policies remain in place for legacy property
-- photos and historical uploads; no existing object is moved or deleted.
drop policy if exists workspace_documents_select_member on storage.objects;
create policy workspace_documents_select_member
  on storage.objects for select to authenticated
  using (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = 'workspaces'
    and (storage.foldername(name))[3] = 'members'
    and (storage.foldername(name))[5] = 'documents'
    and case
      when length((storage.foldername(name))[2]) = 36
       and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
      then private.is_workspace_member(((storage.foldername(name))[2])::uuid)
        and exists (
          select 1
          from public.document_versions v
          where v.storage_bucket = 'documents'
            and v.storage_path = name
            and v.workspace_id = ((storage.foldername(name))[2])::uuid
        )
      else false
    end
  );

drop policy if exists workspace_documents_insert_member on storage.objects;
create policy workspace_documents_insert_member
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = 'workspaces'
    and (storage.foldername(name))[3] = 'members'
    and (storage.foldername(name))[4] = private.current_bower_user_id()::text
    and (storage.foldername(name))[5] = 'documents'
    and length((storage.foldername(name))[2]) = 36
    and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
    and length((storage.foldername(name))[6]) = 36
    and (storage.foldername(name))[6] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
    and length((storage.foldername(name))[7]) = 36
    and (storage.foldername(name))[7] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
    and case
      when length((storage.foldername(name))[2]) = 36
       and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
      then private.is_workspace_member(((storage.foldername(name))[2])::uuid)
      else false
    end
    and case
      when length((storage.foldername(name))[6]) = 36
       and (storage.foldername(name))[6] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
      then exists (
        select 1
        from public.documents d
        where d.id = ((storage.foldername(name))[6])::uuid
          and d.workspace_id = ((storage.foldername(name))[2])::uuid
          and d.deleted_at is null
          and (d.user_id = private.current_bower_user_id()
            or private.can_manage_workspace_properties(d.workspace_id))
      )
      else false
    end
  );

revoke all on public.documents, public.document_categories, public.document_versions,
  public.document_templates, public.document_template_versions,
  public.document_deliveries, public.workspace_document_settings
  from public, anon;

grant select, insert, update on public.documents to authenticated;
grant select, insert, update on public.document_categories to authenticated;
grant select, insert on public.document_versions to authenticated;
grant select, insert, update on public.document_templates to authenticated;
grant select, insert on public.document_template_versions to authenticated;
grant select, insert on public.document_deliveries to authenticated;
grant select, insert, update on public.workspace_document_settings to authenticated;

grant all on public.documents, public.document_categories, public.document_versions,
  public.document_templates, public.document_template_versions,
  public.document_deliveries, public.workspace_document_settings
  to service_role;

comment on table public.documents is
  'Workspace-owned customer documents. The legacy type column is free-form; categories are workspace data.';
comment on table public.document_versions is
  'Immutable document revisions with encrypted structured content or private Storage objects and integrity metadata.';
comment on table public.document_templates is
  'Customer-created reusable templates. No Bower-provided templates are seeded.';
comment on table public.document_template_versions is
  'Immutable saved revisions of customer-created templates; content is encrypted before database storage.';
comment on table public.document_deliveries is
  'Workspace-scoped delivery history tied to the exact document version sent.';
comment on table public.workspace_document_settings is
  'Per-workspace upload and export preferences sourced from database settings.';

commit;

notify pgrst, 'reload schema';

  ),
  constraint document_versions_storage_reference_check
    check ((storage_bucket is null and storage_path is null)
      or (storage_bucket = 'documents' and storage_path is not null)),
  constraint document_versions_content_or_file_check
    check (content_ciphertext is not null or storage_path is not null),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  constraint document_versions_workspace_id_id_unique unique (workspace_id, id),
  constraint document_versions_document_number_unique unique (document_id, version_number),
  constraint document_versions_document_workspace_fk
    foreign key (workspace_id, document_id)
    references public.documents(workspace_id, id) on delete restrict,
  constraint document_versions_storage_object_unique unique (storage_bucket, storage_path)
);

-- Preserve every existing uploaded file as version 1. This is a metadata
-- migration only; it does not move or delete any Storage object.
insert into public.document_versions (
  workspace_id, document_id, version_number, storage_bucket, storage_path,
  original_file_name, mime_type, file_size, created_by, created_at
)
select
  d.workspace_id,
  d.id,
  1,
  'documents',
  case
    when position('/storage/v1/object/public/documents/' in d.file_url) > 0
      then split_part(split_part(d.file_url, '/storage/v1/object/public/documents/', 2), '?', 1)
    when position('/storage/v1/object/sign/documents/' in d.file_url) > 0
      then split_part(split_part(d.file_url, '/storage/v1/object/sign/documents/', 2), '?', 1)
    else ltrim(split_part(d.file_url, '?', 1), '/')
  end,
  coalesce(nullif(d.name, ''), 'document'),
  d.mime_type,
  d.file_size,
  d.user_id,
  coalesce(d.created_at, now())
from public.documents d
where d.file_url is not null
on conflict (document_id, version_number) do nothing;

update public.documents d
set current_version_id = v.id
from public.document_versions v
where v.document_id = d.id
  and v.workspace_id = d.workspace_id
  and v.version_number = 1
  and d.current_version_id is null;

create table if not exists public.document_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  description text,
  current_version_id uuid,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint document_templates_workspace_id_id_unique unique (workspace_id, id)
);

create unique index if not exists document_templates_workspace_name_uidx
  on public.document_templates(workspace_id, lower(name))
  where archived_at is null;

create table if not exists public.document_template_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  template_id uuid not null,
  version_number integer not null check (version_number > 0),
  content_format text not null check (char_length(btrim(content_format)) between 1 and 80),
  content jsonb not null,
  variable_schema jsonb not null default '[]'::jsonb,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint document_template_versions_workspace_id_id_unique unique (workspace_id, id),
  constraint document_template_versions_template_pointer_unique unique (workspace_id, template_id, id),
  constraint document_template_versions_number_unique unique (template_id, version_number),
  constraint document_template_versions_template_workspace_fk
    foreign key (workspace_id, template_id)
    references public.document_templates(workspace_id, id) on delete restrict
);

do $template_fk$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.document_templates'::regclass
      and conname = 'document_templates_current_version_workspace_fk'
  ) then
    alter table public.document_templates
      add constraint document_templates_current_version_workspace_fk
      foreign key (workspace_id, id, current_version_id)
      references public.document_template_versions(workspace_id, template_id, id)
      on delete restrict;
  end if;
end;
$template_fk$;

create table if not exists public.document_deliveries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  document_id uuid not null,
  document_version_id uuid not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  recipient_user_id uuid references auth.users(id) on delete set null,
  recipient_name text,
  recipient_email text,
  channel text not null check (char_length(btrim(channel)) between 1 and 80),
  status text not null default 'queued'
    check (status in ('queued', 'sending', 'sent', 'delivered', 'opened', 'failed', 'cancelled')),
  subject text,
  message text,
  provider text,
  provider_message_id text,
  failure_reason text,
  metadata jsonb not null default '{}'::jsonb,
  queued_at timestamptz not null default now(),
  sent_at timestamptz,
  delivered_at timestamptz,
  opened_at timestamptz,
  failed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint document_deliveries_document_workspace_fk
    foreign key (workspace_id, document_id)
    references public.documents(workspace_id, id) on delete restrict,
  constraint document_deliveries_version_workspace_fk
    foreign key (workspace_id, document_version_id)
    references public.document_versions(workspace_id, id) on delete restrict
);

create index if not exists document_deliveries_workspace_created_idx
  on public.document_deliveries(workspace_id, created_at desc);

create index if not exists document_deliveries_document_created_idx
  on public.document_deliveries(document_id, created_at desc);

create table if not exists public.workspace_document_settings (
  workspace_id uuid primary key references public.workspaces(id) on delete restrict,
  max_upload_bytes bigint not null check (max_upload_bytes > 0),
  allowed_mime_types text[] not null default '{}'::text[],
  export_formats text[] not null default '{}'::text[],
  default_export_format text,
  retention_days integer check (retention_days is null or retention_days >= 0),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Initial settings are derived from the existing private Storage bucket, not
-- from a hard-coded document catalogue. No template or category rows are seeded.
insert into public.workspace_document_settings (
  workspace_id, max_upload_bytes, allowed_mime_types
)
select
  w.id,
  coalesce(b.file_size_limit, 10485760),
  coalesce(b.allowed_mime_types, '{}'::text[])
from public.workspaces w
left join storage.buckets b on b.id = 'documents'
on conflict (workspace_id) do nothing;

-- Retain customer-defined legacy labels by converting their existing values
-- into workspace-owned category rows. No Bower preset labels are inserted.
insert into public.document_categories (workspace_id, name, created_by)
select
  d.workspace_id,
  min(btrim(d.type)),
  (array_agg(d.user_id))[1]
from public.documents d
where nullif(btrim(d.type), '') is not null
group by d.workspace_id, lower(btrim(d.type))
on conflict do nothing;

update public.documents d
set category_id = c.id
from public.document_categories c
where c.workspace_id = d.workspace_id
  and lower(c.name) = lower(btrim(d.type))
  and d.category_id is null;

do $document_fk$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.documents'::regclass
      and conname = 'documents_category_workspace_fk'
  ) then
    alter table public.documents
      add constraint documents_category_workspace_fk
      foreign key (workspace_id, category_id)
      references public.document_categories(workspace_id, id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.documents'::regclass
      and conname = 'documents_current_version_workspace_fk'
  ) then
    alter table public.documents
      add constraint documents_current_version_workspace_fk
      foreign key (workspace_id, current_version_id)
      references public.document_versions(workspace_id, id)
      on delete restrict;
  end if;
end;
$document_fk$;

-- New documents must explicitly belong to a workspace. Property, unit,
-- tenant, management agreement and category references must all resolve
-- inside that same workspace. Workspace ownership and creator identity cannot
-- be silently reassigned by an ordinary update.
create or replace function private.guard_document_workspace_context()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_service_role boolean := coalesce(auth.jwt() ->> 'role', '') = 'service_role';
begin
  if new.workspace_id is null then
    raise exception 'document_workspace_required' using errcode = '23502';
  end if;

  if tg_op = 'UPDATE' then
    if new.workspace_id is distinct from old.workspace_id
       or new.user_id is distinct from old.user_id then
      raise exception 'document_workspace_and_creator_are_immutable' using errcode = '42501';
    end if;
  elsif not v_service_role
        and new.user_id is distinct from private.current_bower_user_id() then
    raise exception 'document_creator_must_match_authenticated_user' using errcode = '42501';
  end if;

  if new.property_id is not null and not exists (
    select 1 from public.properties p
    where p.id = new.property_id and p.workspace_id = new.workspace_id
  ) then
    raise exception 'document_property_must_belong_to_workspace' using errcode = '23503';
  end if;

  if new.unit_id is not null and not exists (
    select 1
    from public.property_units u
    join public.properties p on p.id = u.property_id
    where u.id = new.unit_id
      and p.workspace_id = new.workspace_id
      and (new.property_id is null or u.property_id = new.property_id)
  ) then
    raise exception 'document_unit_must_belong_to_workspace_property' using errcode = '23503';
  end if;

  if new.tenant_id is not null and not exists (
    select 1
    from public.tenants t
    join public.properties p on p.id = t.property_id
    where t.id = new.tenant_id
      and p.workspace_id = new.workspace_id
      and (new.property_id is null or t.property_id = new.property_id)
  ) then
    raise exception 'document_tenant_must_belong_to_workspace_property' using errcode = '23503';
  end if;

  if new.management_arrangement_id is not null and not exists (
    select 1
    from public.property_management_arrangements a
    join public.properties p on p.id = a.property_id
    where a.id = new.management_arrangement_id
      and p.workspace_id = new.workspace_id
      and (new.property_id is null or a.property_id = new.property_id)
  ) then
    raise exception 'document_management_arrangement_must_belong_to_workspace_property' using errcode = '23503';
  end if;

  if new.category_id is not null and not exists (
    select 1 from public.document_categories c
    where c.id = new.category_id and c.workspace_id = new.workspace_id
      and c.archived_at is null
  ) then
    raise exception 'document_category_must_be_active_in_workspace' using errcode = '23503';
  end if;

  if new.current_version_id is not null and not exists (
    select 1 from public.document_versions v
    where v.id = new.current_version_id
      and v.workspace_id = new.workspace_id
      and v.document_id = new.id
  ) then
    raise exception 'current_document_version_must_belong_to_document' using errcode = '23503';
  end if;

  return new;
end;
$function$;

revoke all on function private.guard_document_workspace_context() from public, anon, authenticated;
drop trigger if exists guard_document_workspace_context_before_write on public.documents;
create trigger guard_document_workspace_context_before_write
  before insert or update on public.documents
  for each row execute function private.guard_document_workspace_context();

create or replace function private.reject_document_revision_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  raise exception 'document_revision_is_immutable' using errcode = '42501';
end;
$function$;

revoke all on function private.reject_document_revision_mutation() from public, anon, authenticated;
drop trigger if exists document_versions_immutable on public.document_versions;
create trigger document_versions_immutable
  before update or delete on public.document_versions
  for each row execute function private.reject_document_revision_mutation();

drop trigger if exists document_template_versions_immutable on public.document_template_versions;
create trigger document_template_versions_immutable
  before update or delete on public.document_template_versions
  for each row execute function private.reject_document_revision_mutation();

create or replace function private.guard_document_version_append()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare v_expected integer;
begin
  perform 1 from public.documents d
   where d.id = new.document_id
     and d.workspace_id = new.workspace_id
     and d.deleted_at is null
   for update;
  if not found then
    raise exception 'document_not_found_or_archived' using errcode = '23503';
  end if;

  select coalesce(max(v.version_number), 0) + 1 into v_expected
    from public.document_versions v where v.document_id = new.document_id;
  if new.version_number <> v_expected then
    raise exception 'document_version_must_be_next_sequential_revision' using errcode = '23514';
  end if;
  return new;
end;
$function$;

revoke all on function private.guard_document_version_append() from public, anon, authenticated;
drop trigger if exists guard_document_version_append_before_insert on public.document_versions;
create trigger guard_document_version_append_before_insert
  before insert on public.document_versions
  for each row execute function private.guard_document_version_append();

create or replace function private.set_document_current_version()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  update public.documents
     set current_version_id = new.id
   where id = new.document_id and workspace_id = new.workspace_id;
  return new;
end;
$function$;

revoke all on function private.set_document_current_version() from public, anon, authenticated;
drop trigger if exists set_document_current_version_after_insert on public.document_versions;
create trigger set_document_current_version_after_insert
  after insert on public.document_versions
  for each row execute function private.set_document_current_version();

create or replace function private.guard_document_template_version_append()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare v_expected integer;
begin
  perform 1 from public.document_templates t
   where t.id = new.template_id
     and t.workspace_id = new.workspace_id
     and t.archived_at is null
   for update;
  if not found then
    raise exception 'document_template_not_found_or_archived' using errcode = '23503';
  end if;

  select coalesce(max(v.version_number), 0) + 1 into v_expected
    from public.document_template_versions v where v.template_id = new.template_id;
  if new.version_number <> v_expected then
    raise exception 'document_template_version_must_be_next_sequential_revision' using errcode = '23514';
  end if;
  return new;
end;
$function$;

revoke all on function private.guard_document_template_version_append() from public, anon, authenticated;
drop trigger if exists guard_document_template_version_append_before_insert on public.document_template_versions;
create trigger guard_document_template_version_append_before_insert
  before insert on public.document_template_versions
  for each row execute function private.guard_document_template_version_append();

create or replace function private.set_document_template_current_version()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  update public.document_templates
     set current_version_id = new.id, updated_at = now()
   where id = new.template_id and workspace_id = new.workspace_id;
  return new;
end;
$function$;

revoke all on function private.set_document_template_current_version() from public, anon, authenticated;
drop trigger if exists set_document_template_current_version_after_insert on public.document_template_versions;
create trigger set_document_template_current_version_after_insert
  after insert on public.document_template_versions
  for each row execute function private.set_document_template_current_version();

create or replace function private.guard_document_template_identity()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if new.workspace_id is distinct from old.workspace_id
     or new.created_by is distinct from old.created_by then
    raise exception 'document_template_workspace_and_creator_are_immutable' using errcode = '42501';
  end if;
  return new;
end;
$function$;

revoke all on function private.guard_document_template_identity() from public, anon, authenticated;
drop trigger if exists guard_document_template_identity_before_update on public.document_templates;
create trigger guard_document_template_identity_before_update
  before update on public.document_templates
  for each row execute function private.guard_document_template_identity();


drop policy if exists "Users can view their own documents" on public.documents;
drop policy if exists "Users can insert their own documents" on public.documents;
drop policy if exists "Users can update their own documents" on public.documents;
drop policy if exists "Users can delete their own documents" on public.documents;
drop policy if exists documents_manage_property_access on public.documents;
drop policy if exists documents_select_property_access on public.documents;

alter table public.documents enable row level security;
alter table public.document_categories enable row level security;
alter table public.document_versions enable row level security;
alter table public.document_templates enable row level security;
alter table public.document_template_versions enable row level security;
alter table public.document_deliveries enable row level security;
alter table public.workspace_document_settings enable row level security;

create policy documents_select_workspace_member
  on public.documents for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy documents_insert_workspace_member
  on public.documents for insert to authenticated
  with check (
    user_id = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
  );

create policy documents_update_workspace_member
  on public.documents for update to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and (user_id = private.current_bower_user_id()
      or private.can_manage_workspace_properties(workspace_id))
  )
  with check (
    private.is_workspace_member(workspace_id)
    and (user_id = private.current_bower_user_id()
      or private.can_manage_workspace_properties(workspace_id))
  );

create policy document_categories_select_workspace_member
  on public.document_categories for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy document_categories_insert_workspace_member
  on public.document_categories for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
  );

create policy document_categories_update_workspace_manager
  on public.document_categories for update to authenticated
  using (private.can_manage_workspace_properties(workspace_id))
  with check (private.can_manage_workspace_properties(workspace_id));

create policy document_versions_select_workspace_member
  on public.document_versions for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy document_versions_insert_document_editor
  on public.document_versions for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and storage_bucket = 'documents'
    and storage_path like (
      'workspaces/' || workspace_id::text ||
      '/members/' || private.current_bower_user_id()::text ||
      '/documents/' || document_id::text || '/' || id::text || '/%'
    )
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = public.document_versions.workspace_id
        and (d.user_id = private.current_bower_user_id()
          or private.can_manage_workspace_properties(public.document_versions.workspace_id))
        and d.deleted_at is null
    )
  );

create policy document_templates_select_workspace_member
  on public.document_templates for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy document_templates_insert_workspace_member
  on public.document_templates for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
  );

create policy document_templates_update_creator_or_manager
  on public.document_templates for update to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and (created_by = private.current_bower_user_id()
      or private.can_manage_workspace_properties(workspace_id))
  )
  with check (
    private.is_workspace_member(workspace_id)
    and (created_by = private.current_bower_user_id()
      or private.can_manage_workspace_properties(workspace_id))
  );

create policy document_template_versions_select_workspace_member
  on public.document_template_versions for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy document_template_versions_insert_template_editor
  on public.document_template_versions for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and exists (
      select 1 from public.document_templates t
      where t.id = template_id
        and t.workspace_id = public.document_template_versions.workspace_id
        and (t.created_by = private.current_bower_user_id()
          or private.can_manage_workspace_properties(public.document_template_versions.workspace_id))
        and t.archived_at is null
    )
  );

create policy document_deliveries_select_workspace_member
  on public.document_deliveries for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy document_deliveries_insert_workspace_member
  on public.document_deliveries for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = public.document_deliveries.workspace_id
        and d.deleted_at is null
    )
    and exists (
      select 1 from public.document_versions v
      where v.id = document_version_id
        and v.document_id = document_id
        and v.workspace_id = public.document_deliveries.workspace_id
    )
  );

create policy workspace_document_settings_select_member
  on public.workspace_document_settings for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy workspace_document_settings_insert_manager
  on public.workspace_document_settings for insert to authenticated
  with check (private.can_manage_workspace_properties(workspace_id));

create policy workspace_document_settings_update_manager
  on public.workspace_document_settings for update to authenticated
  using (private.can_manage_workspace_properties(workspace_id))
  with check (private.can_manage_workspace_properties(workspace_id));

-- Keep database-managed timestamps consistent for mutable configuration.
create or replace function private.touch_workspace_document_configuration()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

revoke all on function private.touch_workspace_document_configuration() from public, anon, authenticated;
drop trigger if exists touch_document_categories_updated_at on public.document_categories;
create trigger touch_document_categories_updated_at
  before update on public.document_categories
  for each row execute function private.touch_workspace_document_configuration();
drop trigger if exists touch_document_templates_updated_at on public.document_templates;
create trigger touch_document_templates_updated_at
  before update on public.document_templates
  for each row execute function private.touch_workspace_document_configuration();
drop trigger if exists touch_workspace_document_settings_updated_at on public.workspace_document_settings;
create trigger touch_workspace_document_settings_updated_at
  before update on public.workspace_document_settings
  for each row execute function private.touch_workspace_document_configuration();

create or replace function private.provision_workspace_document_settings()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  insert into public.workspace_document_settings (
    workspace_id, max_upload_bytes, allowed_mime_types
  )
  select new.id,
         coalesce(b.file_size_limit, 10485760),
         coalesce(b.allowed_mime_types, '{}'::text[])
  from (select 1) seed
  left join storage.buckets b on b.id = 'documents'
  on conflict (workspace_id) do nothing;
  return new;
end;
$function$;

revoke all on function private.provision_workspace_document_settings() from public, anon, authenticated;
drop trigger if exists provision_workspace_document_settings_after_insert on public.workspaces;
create trigger provision_workspace_document_settings_after_insert
  after insert on public.workspaces
  for each row execute function private.provision_workspace_document_settings();

-- Immutable workspace paths:
-- workspaces/{workspace_id}/members/{user_id}/documents/{document_id}/{version_id}/{file}
-- Existing user-folder Storage policies remain in place for legacy property
-- photos and historical uploads; no existing object is moved or deleted.
drop policy if exists workspace_documents_select_member on storage.objects;
create policy workspace_documents_select_member
  on storage.objects for select to authenticated
  using (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = 'workspaces'
    and (storage.foldername(name))[3] = 'members'
    and (storage.foldername(name))[5] = 'documents'
    and case
      when length((storage.foldername(name))[2]) = 36
       and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
      then private.is_workspace_member(((storage.foldername(name))[2])::uuid)
        and exists (
          select 1
          from public.document_versions v
          where v.storage_bucket = 'documents'
            and v.storage_path = name
            and v.workspace_id = ((storage.foldername(name))[2])::uuid
        )
      else false
    end
  );

drop policy if exists workspace_documents_insert_member on storage.objects;
create policy workspace_documents_insert_member
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = 'workspaces'
    and (storage.foldername(name))[3] = 'members'
    and (storage.foldername(name))[4] = private.current_bower_user_id()::text
    and (storage.foldername(name))[5] = 'documents'
    and length((storage.foldername(name))[2]) = 36
    and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
    and length((storage.foldername(name))[6]) = 36
    and (storage.foldername(name))[6] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
    and length((storage.foldername(name))[7]) = 36
    and (storage.foldername(name))[7] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
    and case
      when length((storage.foldername(name))[2]) = 36
       and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
      then private.is_workspace_member(((storage.foldername(name))[2])::uuid)
      else false
    end
    and case
      when length((storage.foldername(name))[6]) = 36
       and (storage.foldername(name))[6] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
      then exists (
        select 1
        from public.documents d
        where d.id = ((storage.foldername(name))[6])::uuid
          and d.workspace_id = ((storage.foldername(name))[2])::uuid
          and d.deleted_at is null
          and (d.user_id = private.current_bower_user_id()
            or private.can_manage_workspace_properties(d.workspace_id))
      )
      else false
    end
  );

revoke all on public.documents, public.document_categories, public.document_versions,
  public.document_templates, public.document_template_versions,
  public.document_deliveries, public.workspace_document_settings
  from public, anon;

grant select, insert, update on public.documents to authenticated;
grant select, insert, update on public.document_categories to authenticated;
grant select, insert on public.document_versions to authenticated;
grant select, insert, update on public.document_templates to authenticated;
grant select, insert on public.document_template_versions to authenticated;
grant select, insert on public.document_deliveries to authenticated;
grant select, insert, update on public.workspace_document_settings to authenticated;

grant all on public.documents, public.document_categories, public.document_versions,
  public.document_templates, public.document_template_versions,
  public.document_deliveries, public.workspace_document_settings
  to service_role;

comment on table public.documents is
  'Workspace-owned customer documents. The legacy type column is free-form; categories are workspace data.';
comment on table public.document_versions is
  'Immutable document revisions referencing private Storage objects and their integrity metadata.';
comment on table public.document_templates is
  'Customer-created reusable templates. No Bower-provided templates are seeded.';
comment on table public.document_template_versions is
  'Immutable saved revisions of customer-created templates.';
comment on table public.document_deliveries is
  'Workspace-scoped delivery history tied to the exact document version sent.';
comment on table public.workspace_document_settings is
  'Per-workspace upload and export preferences sourced from database settings.';

commit;

notify pgrst, 'reload schema';
