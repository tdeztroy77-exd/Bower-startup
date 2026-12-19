-- 90-workspace-document-foundation.sql
-- Workspace-owned documents, immutable versions, customer-owned templates,
-- configurable categories/settings, delivery history and version-bound signing.
-- No Bower-supplied categories or templates are seeded.

begin;

create table if not exists public.document_categories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  name text not null,
  description text,
  color text,
  sort_order integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references auth.users(id) on delete set null,
  constraint document_categories_name_nonempty check (length(btrim(name)) > 0)
);

create unique index if not exists document_categories_workspace_name_active
  on public.document_categories (workspace_id, lower(btrim(name)))
  where archived_at is null;
create index if not exists document_categories_workspace_order
  on public.document_categories (workspace_id, sort_order, name)
  where archived_at is null;

create table if not exists public.document_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  name text not null,
  description text,
  category_id uuid references public.document_categories(id) on delete set null,
  source_document_id uuid references public.documents(id) on delete set null,
  current_version_id uuid,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references auth.users(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  constraint document_templates_name_nonempty check (length(btrim(name)) > 0)
);

create unique index if not exists document_templates_workspace_name_active
  on public.document_templates (workspace_id, lower(btrim(name)))
  where archived_at is null;
create index if not exists document_templates_workspace_created
  on public.document_templates (workspace_id, created_at desc)
  where archived_at is null;

alter table public.documents
  add column if not exists workspace_id uuid,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists updated_by uuid references auth.users(id) on delete set null,
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists category_id uuid references public.document_categories(id) on delete set null,
  add column if not exists managed_landlord_id uuid references public.managed_landlords(id) on delete set null,
  add column if not exists source_template_id uuid references public.document_templates(id) on delete set null,
  add column if not exists current_version_id uuid,
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references auth.users(id) on delete set null,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

update public.documents d
set workspace_id = coalesce(
  (select p.workspace_id from public.properties p where p.id = d.property_id),
  (select p.workspace_id
     from public.tenants t
     join public.properties p on p.id = t.property_id
    where t.id = d.tenant_id),
  (select p.workspace_id
     from public.property_management_arrangements a
     join public.properties p on p.id = a.property_id
    where a.id = d.management_arrangement_id),
  (select w.id
     from public.workspaces w
    where w.workspace_type = 'personal'
      and w.owner_user_id = d.user_id)
)
where d.workspace_id is null;

update public.documents
set created_by = coalesce(created_by, user_id),
    updated_by = coalesce(updated_by, user_id),
    updated_at = coalesce(updated_at, created_at, now())
where created_by is null or updated_by is null;

do $block$
begin
  if exists (select 1 from public.documents where workspace_id is null) then
    raise exception 'document_workspace_backfill_incomplete: resolve each document owner before applying workspace RLS';
  end if;
end;
$block$;

alter table public.documents
  alter column workspace_id set not null,
  alter column user_id drop not null,
  alter column type drop not null,
  alter column file_url drop not null,
  alter column file_size type bigint using file_size::bigint;

alter table public.documents
  drop constraint if exists documents_type_check,
  drop constraint if exists documents_user_id_fkey;

alter table public.documents
  add constraint documents_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;

do $block$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'documents_workspace_id_fkey'
      and conrelid = 'public.documents'::regclass
  ) then
    alter table public.documents
      add constraint documents_workspace_id_fkey
      foreign key (workspace_id) references public.workspaces(id) on delete restrict;
  end if;
end;
$block$;

create index if not exists documents_workspace_created
  on public.documents (workspace_id, created_at desc)
  where archived_at is null;
create index if not exists documents_workspace_category
  on public.documents (workspace_id, category_id)
  where archived_at is null;
create index if not exists documents_workspace_property
  on public.documents (workspace_id, property_id)
  where property_id is not null and archived_at is null;
create index if not exists documents_workspace_tenant
  on public.documents (workspace_id, tenant_id)
  where tenant_id is not null and archived_at is null;
create index if not exists documents_workspace_landlord
  on public.documents (workspace_id, managed_landlord_id)
  where managed_landlord_id is not null and archived_at is null;

create table if not exists public.document_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  document_id uuid not null references public.documents(id) on delete restrict,
  version_number integer not null check (version_number > 0),
  content_format text,
  content_ciphertext text,
  file_name text,
  mime_type text,
  file_size bigint,
  storage_bucket text not null default 'documents',
  storage_path text,
  storage_status text not null default 'not_applicable'
    check (storage_status in ('pending', 'stored', 'failed', 'not_applicable')),
  storage_uploaded_at timestamptz,
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  version_note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  constraint document_versions_content_or_file
    check (content_ciphertext is not null or storage_path is not null),
  constraint document_versions_storage_path_scope
    check (
      storage_path is null
      or (
        split_part(storage_path, '/', 1) = workspace_id::text
        and split_part(storage_path, '/', 2) = document_id::text
        and split_part(storage_path, '/', 3) = id::text
      )
    ),
  constraint document_versions_document_version_unique
    unique (document_id, version_number)
);

create unique index if not exists document_versions_storage_path_unique
  on public.document_versions (storage_bucket, storage_path)
  where storage_path is not null;
create index if not exists document_versions_document_order
  on public.document_versions (document_id, version_number desc);
create index if not exists document_versions_workspace_created
  on public.document_versions (workspace_id, created_at desc);

alter table public.documents
  add constraint documents_current_version_id_fkey
  foreign key (current_version_id) references public.document_versions(id) on delete set null;

create table if not exists public.document_template_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  template_id uuid not null references public.document_templates(id) on delete restrict,
  version_number integer not null check (version_number > 0),
  content_format text,
  content_ciphertext text not null,
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  output_format text,
  version_note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  constraint document_template_versions_unique
    unique (template_id, version_number)
);

alter table public.document_templates
  add constraint document_templates_current_version_id_fkey
  foreign key (current_version_id) references public.document_template_versions(id) on delete set null;

create index if not exists document_template_versions_order
  on public.document_template_versions (template_id, version_number desc);

create table if not exists public.workspace_document_settings (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  allowed_mime_types text[] not null default '{}'::text[],
  max_file_size_bytes bigint,
  allowed_export_formats text[] not null default '{}'::text[],
  default_export_format text,
  retention_days integer,
  settings jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint workspace_document_max_size_positive
    check (max_file_size_bytes is null or max_file_size_bytes > 0),
  constraint workspace_document_retention_positive
    check (retention_days is null or retention_days > 0)
);

create table if not exists public.document_deliveries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  document_id uuid not null references public.documents(id) on delete restrict,
  document_version_id uuid not null references public.document_versions(id) on delete restrict,
  recipient_user_id uuid references auth.users(id) on delete set null,
  recipient_email text,
  recipient_phone text,
  channel text not null check (channel in ('email', 'sms', 'secure_link', 'esign')),
  status text not null default 'queued'
    check (status in ('queued', 'sent', 'delivered', 'failed', 'cancelled', 'expired')),
  scheduled_at timestamptz,
  sent_at timestamptz,
  delivered_at timestamptz,
  failed_at timestamptz,
  expires_at timestamptz,
  provider text,
  provider_message_id text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists document_deliveries_workspace_created
  on public.document_deliveries (workspace_id, created_at desc);
create index if not exists document_deliveries_document_version
  on public.document_deliveries (document_id, document_version_id);

create table if not exists public.document_delivery_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  delivery_id uuid not null references public.document_deliveries(id) on delete restrict,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  occurred_at timestamptz not null default now()
);

create index if not exists document_delivery_events_delivery_time
  on public.document_delivery_events (delivery_id, occurred_at desc);

alter table public.esign_requests
  add column if not exists workspace_id uuid,
  add column if not exists document_id uuid,
  add column if not exists document_version_id uuid,
  add column if not exists signed_document_version_id uuid,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists consent_text text,
  add column if not exists signature_metadata jsonb not null default '{}'::jsonb;

update public.esign_requests r
set workspace_id = coalesce(
  (select p.workspace_id
     from public.tenants t
     join public.properties p on p.id = t.property_id
    where t.id = r.tenant_id),
  (select w.id
     from public.workspaces w
    where w.workspace_type = 'personal'
      and w.owner_user_id = r.user_id)
),
created_by = coalesce(created_by, user_id)
where workspace_id is null or created_by is null;

do $block$
begin
  if exists (select 1 from public.esign_requests where workspace_id is null) then
    raise exception 'esign_workspace_backfill_incomplete: resolve each signing request workspace before applying workspace RLS';
  end if;
end;
$block$;

alter table public.esign_requests
  alter column workspace_id set not null,
  alter column user_id drop not null,
  alter column tenant_id drop not null,
  alter column template_id drop not null,
  alter column fields set default '{}'::jsonb;

alter table public.esign_requests
  drop constraint if exists esign_requests_user_id_fkey,
  drop constraint if exists esign_requests_tenant_id_fkey;

alter table public.esign_requests
  add constraint esign_requests_user_id_fkey
    foreign key (user_id) references auth.users(id) on delete set null,
  add constraint esign_requests_tenant_id_fkey
    foreign key (tenant_id) references public.tenants(id) on delete set null,
  add constraint esign_requests_workspace_id_fkey
    foreign key (workspace_id) references public.workspaces(id) on delete restrict,
  add constraint esign_requests_document_id_fkey
    foreign key (document_id) references public.documents(id) on delete restrict,
  add constraint esign_requests_document_version_id_fkey
    foreign key (document_version_id) references public.document_versions(id) on delete restrict,
  add constraint esign_requests_signed_document_version_id_fkey
    foreign key (signed_document_version_id) references public.document_versions(id) on delete set null;

do $block$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'esign_requests_version_binding_check'
      and conrelid = 'public.esign_requests'::regclass
  ) then
    alter table public.esign_requests
      add constraint esign_requests_version_binding_check
      check (
        document_version_id is null
        or (
          document_id is not null
          and workspace_id is not null
          and document_hash is not null
        )
      );
  end if;
end;
$block$;

alter table public.esign_events
  add column if not exists workspace_id uuid,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

update public.esign_events e
set workspace_id = r.workspace_id
from public.esign_requests r
where r.id = e.request_id
  and e.workspace_id is null;

do $block$
begin
  if exists (select 1 from public.esign_events where workspace_id is null) then
    raise exception 'esign_event_workspace_backfill_incomplete';
  end if;
end;
$block$;

alter table public.esign_events
  alter column workspace_id set not null;

do $block$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'esign_events_workspace_id_fkey'
      and conrelid = 'public.esign_events'::regclass
  ) then
    alter table public.esign_events
      add constraint esign_events_workspace_id_fkey
      foreign key (workspace_id) references public.workspaces(id) on delete restrict;
  end if;
end;
$block$;

create index if not exists esign_requests_workspace_created
  on public.esign_requests (workspace_id, created_at desc);
create index if not exists esign_requests_document_version
  on public.esign_requests (document_version_id)
  where document_version_id is not null;
create index if not exists esign_events_workspace_created
  on public.esign_events (workspace_id, created_at desc);

-- Sensitive document text is encrypted by the application field-encryption
-- layer before it reaches Postgres. Enforce the versioned AES-GCM envelope at
-- the database boundary so direct client writes cannot store plaintext.
create or replace function private.is_ciphertext_envelope(value text)
returns boolean
language sql
immutable
strict
set search_path = pg_catalog
as $function$
  select value ~ '^v[0-9]+:[A-Za-z0-9+/]+={0,2}:[A-Za-z0-9+/]+={0,2}:[A-Za-z0-9+/]*={0,2} Workspace owners/admins/managers
-- manage workspace-wide categories, templates and settings; every active
-- member may create and maintain their own documents.
create or replace function private.can_manage_workspace_documents(target_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select exists (
    select 1
    from public.workspace_memberships wm
    where wm.workspace_id = target_workspace_id
      and wm.user_id = private.current_bower_user_id()
      and wm.status = 'active'
      and wm.accepted_at is not null
      and wm.role in ('owner', 'admin', 'manager')
  );
$function$;

revoke all on function private.can_manage_workspace_documents(uuid) from public, anon;
grant execute on function private.can_manage_workspace_documents(uuid) to authenticated, service_role;

-- Derive legacy-linked documents into the correct workspace, but never use
-- documents.user_id as an access grant for a company-owned property.
create or replace function private.prepare_workspace_document()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_workspace_id uuid;
  v_property_id uuid;
  v_unit_property_id uuid;
  v_is_service_role boolean := coalesce(auth.jwt() ->> 'role', '') = 'service_role';
begin
  if tg_op = 'INSERT' then
    if new.created_by is null then new.created_by := v_actor; end if;
    if new.user_id is null then new.user_id := coalesce(new.created_by, v_actor); end if;
    if new.updated_by is null then new.updated_by := coalesce(new.created_by, v_actor); end if;

    if new.tenant_id is not null then
      select t.property_id, t.unit_id into v_property_id, v_unit_property_id
      from public.tenants t
      where t.id = new.tenant_id;
      if not found then
        raise exception 'document_tenant_not_found' using errcode = '23503';
      end if;
      if new.property_id is null then new.property_id := v_property_id; end if;
      if new.unit_id is null then new.unit_id := v_unit_property_id; end if;
    end if;

    if new.property_id is null and new.unit_id is not null then
      select u.property_id into new.property_id
      from public.property_units u where u.id = new.unit_id;
    end if;

    if new.management_arrangement_id is not null and new.property_id is null then
      select a.property_id into new.property_id
      from public.property_management_arrangements a
      where a.id = new.management_arrangement_id;
      if new.property_id is null then
        raise exception 'document_management_arrangement_not_found' using errcode = '23503';
      end if;
    end if;

    if new.workspace_id is null and new.property_id is not null then
      select p.workspace_id into new.workspace_id
      from public.properties p where p.id = new.property_id;
    end if;

    if new.workspace_id is null and new.managed_landlord_id is not null then
      select w.id into new.workspace_id
      from public.managed_landlords ml
      left join public.workspaces w
        on w.workspace_type = 'company' and w.company_id = ml.company_id
      where ml.id = new.managed_landlord_id;
    end if;

    if new.workspace_id is null then
      select w.id into new.workspace_id
      from public.workspaces w
      where w.workspace_type = 'personal'
        and w.owner_user_id = coalesce(new.created_by, new.user_id);
    end if;

    if new.workspace_id is null then
      raise exception 'document_workspace_required' using errcode = '23502';
    end if;
  else
    new.workspace_id := old.workspace_id;
    new.created_by := old.created_by;
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    new.updated_by := v_actor;
    new.updated_at := now();
  end if;

  if new.unit_id is not null then
    select u.property_id into v_unit_property_id
    from public.property_units u where u.id = new.unit_id;
    if v_unit_property_id is null or v_unit_property_id is distinct from new.property_id then
      raise exception 'document_unit_must_belong_to_linked_property' using errcode = '23514';
    end if;
  end if;

  if new.management_arrangement_id is not null and not exists (
    select 1 from public.property_management_arrangements a
    where a.id = new.management_arrangement_id
      and a.property_id = new.property_id
  ) then
    raise exception 'document_management_arrangement_must_belong_to_linked_property' using errcode = '23514';
  end if;

  if new.category_id is not null and not exists (
    select 1 from public.document_categories c
    where c.id = new.category_id and c.workspace_id = new.workspace_id
  ) then
    raise exception 'document_category_workspace_mismatch' using errcode = '23514';
  end if;

  if new.source_template_id is not null and not exists (
    select 1 from public.document_templates t
    where t.id = new.source_template_id and t.workspace_id = new.workspace_id
  ) then
    raise exception 'document_template_workspace_mismatch' using errcode = '23514';
  end if;

  if not v_is_service_role and new.managed_landlord_id is not null and not exists (
    select 1 from public.managed_landlords ml
    where ml.id = new.managed_landlord_id
      and (
        ml.user_id = v_actor
        or (ml.company_id is not null and public.is_company_member(ml.company_id, v_actor))
      )
  ) then
    raise exception 'document_landlord_access_required' using errcode = '42501';
  end if;

  if not v_is_service_role then
    if tg_op = 'INSERT' then
      if new.created_by is distinct from v_actor then
        raise exception 'document_creator_must_be_current_user' using errcode = '42501';
      end if;
      if not private.is_workspace_member(new.workspace_id) then
        raise exception 'document_workspace_membership_required' using errcode = '42501';
      end if;
    end if;

    if new.property_id is not null and not (
      private.can_access_property(new.property_id)
      or private.can_view_legal_owner_property(new.property_id)
    ) then
      raise exception 'document_property_access_required' using errcode = '42501';
    end if;

    if new.tenant_id is not null and not private.can_access_property_service(
      new.property_id, new.unit_id, array['tenant_relations']::text[]
    ) then
      raise exception 'document_tenant_service_access_required' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$function$;

revoke all on function private.prepare_workspace_document() from public, anon, authenticated;
drop trigger if exists prepare_workspace_document_before_write on public.documents;
create trigger prepare_workspace_document_before_write
  before insert or update on public.documents
  for each row execute function private.prepare_workspace_document();

-- Version rows belong to one document/workspace, are sequential and have an
-- opaque workspace/document/version storage key. Only upload state may change.
create or replace function private.guard_document_version_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_workspace_id uuid;
  v_next_version integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.document_id::text, 9132));

  select d.workspace_id into v_workspace_id
  from public.documents d where d.id = new.document_id;
  if v_workspace_id is null or v_workspace_id is distinct from new.workspace_id then
    raise exception 'document_version_workspace_mismatch' using errcode = '23514';
  end if;

  select coalesce(max(v.version_number), 0) + 1 into v_next_version
  from public.document_versions v where v.document_id = new.document_id;
  if new.version_number is distinct from v_next_version then
    raise exception 'document_version_number_must_be_sequential' using errcode = '23514';
  end if;

  if new.storage_path is not null and (
    split_part(new.storage_path, '/', 1) <> new.workspace_id::text
    or split_part(new.storage_path, '/', 2) <> new.document_id::text
    or split_part(new.storage_path, '/', 3) <> new.id::text
  ) then
    raise exception 'document_storage_path_scope_mismatch' using errcode = '23514';
  end if;

  if new.created_by is null then new.created_by := private.current_bower_user_id(); end if;
  return new;
end;
$function$;

create or replace function private.guard_document_version_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if tg_op = 'DELETE' then
    raise exception 'document_versions_are_immutable' using errcode = '42501';
  end if;

  if (to_jsonb(new) - array['storage_status', 'storage_uploaded_at'])
       is distinct from
     (to_jsonb(old) - array['storage_status', 'storage_uploaded_at']) then
    raise exception 'document_versions_are_immutable' using errcode = '42501';
  end if;

  if old.storage_status = 'stored' and new.storage_status <> 'stored' then
    raise exception 'stored_document_version_cannot_be_reopened' using errcode = '42501';
  end if;
  if new.storage_status = 'stored' and new.storage_uploaded_at is null then
    new.storage_uploaded_at := now();
  end if;
  return new;
end;
$function$;

create or replace function private.guard_document_current_version()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_workspace_id uuid;
  v_document_id uuid;
  v_new_number integer;
  v_old_number integer;
begin
  if new.current_version_id is not distinct from old.current_version_id then
    return new;
  end if;
  if new.current_version_id is null then
    raise exception 'document_current_version_cannot_be_cleared' using errcode = '23514';
  end if;

  select v.workspace_id, v.document_id, v.version_number
    into v_workspace_id, v_document_id, v_new_number
  from public.document_versions v
  where v.id = new.current_version_id;

  if v_document_id is distinct from new.id or v_workspace_id is distinct from new.workspace_id then
    raise exception 'document_current_version_mismatch' using errcode = '23514';
  end if;

  if old.current_version_id is not null then
    select v.version_number into v_old_number
    from public.document_versions v where v.id = old.current_version_id;
    if v_new_number <= v_old_number then
      raise exception 'document_current_version_must_advance' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$function$;

create or replace function private.guard_document_template_version_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_workspace_id uuid;
  v_next_version integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.template_id::text, 9133));

  select t.workspace_id into v_workspace_id
  from public.document_templates t where t.id = new.template_id;
  if v_workspace_id is null or v_workspace_id is distinct from new.workspace_id then
    raise exception 'document_template_version_workspace_mismatch' using errcode = '23514';
  end if;

  select coalesce(max(v.version_number), 0) + 1 into v_next_version
  from public.document_template_versions v where v.template_id = new.template_id;
  if new.version_number is distinct from v_next_version then
    raise exception 'document_template_version_number_must_be_sequential' using errcode = '23514';
  end if;

  if new.created_by is null then new.created_by := private.current_bower_user_id(); end if;
  return new;
end;
$function$;

create or replace function private.guard_document_template_version_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  raise exception 'document_template_versions_are_immutable' using errcode = '42501';
end;
$function$;

create or replace function private.guard_document_template_current_version()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_workspace_id uuid;
  v_template_id uuid;
  v_new_number integer;
  v_old_number integer;
begin
  if new.current_version_id is not distinct from old.current_version_id then
    return new;
  end if;
  if new.current_version_id is null then
    raise exception 'document_template_current_version_cannot_be_cleared' using errcode = '23514';
  end if;

  select v.workspace_id, v.template_id, v.version_number
    into v_workspace_id, v_template_id, v_new_number
  from public.document_template_versions v
  where v.id = new.current_version_id;

  if v_template_id is distinct from new.id or v_workspace_id is distinct from new.workspace_id then
    raise exception 'document_template_current_version_mismatch' using errcode = '23514';
  end if;

  if old.current_version_id is not null then
    select v.version_number into v_old_number
    from public.document_template_versions v where v.id = old.current_version_id;
    if v_new_number <= v_old_number then
      raise exception 'document_template_current_version_must_advance' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$function$;

create or replace function private.guard_document_category_workspace_identity()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if tg_op = 'UPDATE' then
    if new.workspace_id is distinct from old.workspace_id then
      raise exception 'document_category_workspace_is_immutable' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

create or replace function private.guard_document_template_workspace_links()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if tg_op = 'UPDATE' then
    if new.workspace_id is distinct from old.workspace_id then
      raise exception 'document_template_workspace_is_immutable' using errcode = '42501';
    end if;
  end if;

  if new.category_id is not null and not exists (
    select 1 from public.document_categories c
    where c.id = new.category_id and c.workspace_id = new.workspace_id
  ) then
    raise exception 'document_template_category_workspace_mismatch' using errcode = '23514';
  end if;

  if new.source_document_id is not null and not exists (
    select 1 from public.documents d
    where d.id = new.source_document_id and d.workspace_id = new.workspace_id
  ) then
    raise exception 'document_template_source_workspace_mismatch' using errcode = '23514';
  end if;

  new.updated_at := now();
  return new;
end;
$function$;

create or replace function private.guard_workspace_document_settings_identity()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if tg_op = 'UPDATE' then
    if new.workspace_id is distinct from old.workspace_id then
      raise exception 'workspace_document_settings_identity_is_immutable' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

create or replace function private.guard_document_delivery_binding()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_workspace_id uuid;
  v_document_id uuid;
begin
  select v.workspace_id, v.document_id
    into v_workspace_id, v_document_id
  from public.document_versions v
  where v.id = new.document_version_id;

  if v_document_id is distinct from new.document_id or v_workspace_id is distinct from new.workspace_id then
    raise exception 'document_delivery_version_binding_mismatch' using errcode = '23514';
  end if;

  if tg_op = 'UPDATE' then
    if (
      new.workspace_id is distinct from old.workspace_id
      or new.document_id is distinct from old.document_id
      or new.document_version_id is distinct from old.document_version_id
      or new.channel is distinct from old.channel
      or new.recipient_user_id is distinct from old.recipient_user_id
      or new.recipient_email is distinct from old.recipient_email
      or new.recipient_phone is distinct from old.recipient_phone
      or new.created_by is distinct from old.created_by
    ) then
      raise exception 'document_delivery_identity_is_immutable' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end;
$function$;

create or replace function private.guard_esign_document_version_binding()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_workspace_id uuid;
  v_document_id uuid;
  v_content_hash text;
begin
  if new.document_version_id is not null then
    select v.workspace_id, v.document_id, v.content_hash
      into v_workspace_id, v_document_id, v_content_hash
    from public.document_versions v
    where v.id = new.document_version_id;

    if v_document_id is distinct from new.document_id
       or v_workspace_id is distinct from new.workspace_id then
      raise exception 'esign_document_version_binding_mismatch' using errcode = '23514';
    end if;

    if new.document_hash is distinct from v_content_hash then
      raise exception 'esign_document_hash_must_match_immutable_version' using errcode = '23514';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    if old.document_version_id is not null then
      if new.document_version_id is distinct from old.document_version_id
         or new.document_id is distinct from old.document_id
         or new.workspace_id is distinct from old.workspace_id
         or new.document_hash is distinct from old.document_hash then
        raise exception 'esign_request_document_version_is_immutable' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$function$;

create or replace function private.prepare_document_delivery_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_workspace_id uuid;
  v_is_service_role boolean := coalesce(auth.jwt() ->> 'role', '') = 'service_role';
begin
  select d.workspace_id into v_workspace_id
  from public.document_deliveries d where d.id = new.delivery_id;

  if v_workspace_id is null then
    raise exception 'document_delivery_not_found' using errcode = '23503';
  end if;
  if new.workspace_id is distinct from v_workspace_id then
    raise exception 'document_delivery_event_workspace_mismatch' using errcode = '23514';
  end if;
  if not v_is_service_role then
    if new.created_by is null then new.created_by := private.current_bower_user_id(); end if;
    if new.created_by is distinct from private.current_bower_user_id()
       or not private.is_workspace_member(v_workspace_id) then
      raise exception 'document_delivery_event_access_required' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;

create or replace function private.prepare_esign_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_workspace_id uuid;
begin
  select r.workspace_id into v_workspace_id
  from public.esign_requests r where r.id = new.request_id;

  if v_workspace_id is null then
    raise exception 'esign_request_not_found' using errcode = '23503';
  end if;
  if new.workspace_id is distinct from v_workspace_id then
    raise exception 'esign_event_workspace_mismatch' using errcode = '23514';
  end if;
  return new;
end;
$function$;

create or replace function private.guard_document_delivery_event_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  raise exception 'document_delivery_events_are_immutable' using errcode = '42501';
end;
$function$;

create or replace function private.guard_esign_event_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  raise exception 'esign_events_are_immutable' using errcode = '42501';
end;
$function$;

revoke all on function private.guard_document_category_workspace_identity() from public, anon, authenticated;
revoke all on function private.guard_document_template_workspace_links() from public, anon, authenticated;
revoke all on function private.guard_workspace_document_settings_identity() from public, anon, authenticated;
revoke all on function private.prepare_document_delivery_event() from public, anon, authenticated;
revoke all on function private.prepare_esign_event() from public, anon, authenticated;
revoke all on function private.guard_document_version_insert() from public, anon, authenticated;
revoke all on function private.guard_document_version_mutation() from public, anon, authenticated;
revoke all on function private.guard_document_current_version() from public, anon, authenticated;
revoke all on function private.guard_document_template_version_insert() from public, anon, authenticated;
revoke all on function private.guard_document_template_version_immutable() from public, anon, authenticated;
revoke all on function private.guard_document_template_current_version() from public, anon, authenticated;
revoke all on function private.guard_document_delivery_binding() from public, anon, authenticated;
revoke all on function private.guard_esign_document_version_binding() from public, anon, authenticated;
revoke all on function private.guard_document_delivery_event_immutable() from public, anon, authenticated;
revoke all on function private.guard_esign_event_immutable() from public, anon, authenticated;

drop trigger if exists guard_document_category_workspace_identity on public.document_categories;
create trigger guard_document_category_workspace_identity
  before insert or update on public.document_categories
  for each row execute function private.guard_document_category_workspace_identity();

drop trigger if exists guard_document_template_workspace_links on public.document_templates;
create trigger guard_document_template_workspace_links
  before insert or update on public.document_templates
  for each row execute function private.guard_document_template_workspace_links();

drop trigger if exists guard_workspace_document_settings_identity on public.workspace_document_settings;
create trigger guard_workspace_document_settings_identity
  before insert or update on public.workspace_document_settings
  for each row execute function private.guard_workspace_document_settings_identity();

drop trigger if exists prepare_document_delivery_event on public.document_delivery_events;
create trigger prepare_document_delivery_event
  before insert on public.document_delivery_events
  for each row execute function private.prepare_document_delivery_event();

drop trigger if exists prepare_esign_event on public.esign_events;
create trigger prepare_esign_event
  before insert on public.esign_events
  for each row execute function private.prepare_esign_event();

drop trigger if exists guard_document_version_insert on public.document_versions;
create trigger guard_document_version_insert
  before insert on public.document_versions
  for each row execute function private.guard_document_version_insert();

drop trigger if exists guard_document_version_immutable on public.document_versions;
create trigger guard_document_version_immutable
  before update or delete on public.document_versions
  for each row execute function private.guard_document_version_mutation();

drop trigger if exists guard_document_current_version on public.documents;
create trigger guard_document_current_version
  before update of current_version_id on public.documents
  for each row execute function private.guard_document_current_version();

drop trigger if exists guard_document_template_version_insert on public.document_template_versions;
create trigger guard_document_template_version_insert
  before insert on public.document_template_versions
  for each row execute function private.guard_document_template_version_insert();

drop trigger if exists guard_document_template_version_immutable on public.document_template_versions;
create trigger guard_document_template_version_immutable
  before update or delete on public.document_template_versions
  for each row execute function private.guard_document_template_version_immutable();

drop trigger if exists guard_document_template_current_version on public.document_templates;
create trigger guard_document_template_current_version
  before update of current_version_id on public.document_templates
  for each row execute function private.guard_document_template_current_version();

drop trigger if exists guard_document_delivery_binding on public.document_deliveries;
create trigger guard_document_delivery_binding
  before insert or update of workspace_id, document_id, document_version_id on public.document_deliveries
  for each row execute function private.guard_document_delivery_binding();

drop trigger if exists guard_esign_document_version_binding on public.esign_requests;
create trigger guard_esign_document_version_binding
  before insert or update on public.esign_requests
  for each row execute function private.guard_esign_document_version_binding();

drop trigger if exists guard_document_delivery_event_immutable on public.document_delivery_events;
create trigger guard_document_delivery_event_immutable
  before update or delete on public.document_delivery_events
  for each row execute function private.guard_document_delivery_event_immutable();

drop trigger if exists guard_esign_event_immutable on public.esign_events;
create trigger guard_esign_event_immutable
  before update or delete on public.esign_events
  for each row execute function private.guard_esign_event_immutable();

-- Replace user_id-only document access with workspace-scoped access. Legal
-- owners may read property-level documents, never tenant-specific documents.
drop policy if exists "Users can delete their own documents" on public.documents;
drop policy if exists "Users can insert their own documents" on public.documents;
drop policy if exists "Users can update their own documents" on public.documents;
drop policy if exists "Users can view their own documents" on public.documents;
drop policy if exists documents_manage_property_access on public.documents;
drop policy if exists documents_select_property_access on public.documents;

alter table public.documents enable row level security;
alter table public.document_categories enable row level security;
alter table public.document_templates enable row level security;
alter table public.document_template_versions enable row level security;
alter table public.document_versions enable row level security;
alter table public.workspace_document_settings enable row level security;
alter table public.document_deliveries enable row level security;
alter table public.document_delivery_events enable row level security;
alter table public.esign_requests enable row level security;
alter table public.esign_events enable row level security;

create policy documents_select_workspace
  on public.documents for select to authenticated
  using (
    (
      private.is_workspace_member(workspace_id)
      and (
        tenant_id is null
        or private.can_access_property_service(property_id, unit_id, array['tenant_relations']::text[])
      )
    )
    or (
      property_id is not null
      and tenant_id is null
      and management_arrangement_id is null
      and private.can_view_legal_owner_property(property_id)
    )
  );

create policy documents_insert_workspace
  on public.documents for insert to authenticated
  with check (
    private.is_workspace_member(workspace_id)
    and created_by = private.current_bower_user_id()
    and (property_id is null or private.can_access_property(property_id) or private.can_view_legal_owner_property(property_id))
    and (
      tenant_id is null
      or private.can_access_property_service(property_id, unit_id, array['tenant_relations']::text[])
    )
  );

create policy documents_update_workspace
  on public.documents for update to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and (
      tenant_id is null
      or private.can_access_property_service(property_id, unit_id, array['tenant_relations']::text[])
    )
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  )
  with check (
    private.is_workspace_member(workspace_id)
    and (
      tenant_id is null
      or private.can_access_property_service(property_id, unit_id, array['tenant_relations']::text[])
    )
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  );

create policy document_versions_select_workspace
  on public.document_versions for select to authenticated
  using (
    exists (
      select 1 from public.documents d
      where d.id = document_id
        and (
          (
            private.is_workspace_member(d.workspace_id)
            and (
              d.tenant_id is null
              or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
            )
          )
          or (
            d.property_id is not null
            and d.tenant_id is null
            and d.management_arrangement_id is null
            and private.can_view_legal_owner_property(d.property_id)
          )
        )
    )
  );

create policy document_versions_insert_workspace
  on public.document_versions for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id and d.workspace_id = workspace_id
        and (
          d.created_by = private.current_bower_user_id()
          or private.can_manage_workspace_documents(d.workspace_id)
        )
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy document_versions_update_upload_state
  on public.document_versions for update to authenticated
  using (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  )
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy document_categories_select_workspace
  on public.document_categories for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy document_categories_insert_workspace
  on public.document_categories for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
  );

create policy document_categories_update_workspace
  on public.document_categories for update to authenticated
  using (private.can_manage_workspace_documents(workspace_id))
  with check (private.can_manage_workspace_documents(workspace_id));

create policy document_templates_select_workspace
  on public.document_templates for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy document_templates_insert_workspace
  on public.document_templates for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
  );

create policy document_templates_update_workspace
  on public.document_templates for update to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  )
  with check (
    private.is_workspace_member(workspace_id)
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  );

create policy document_template_versions_select_workspace
  on public.document_template_versions for select to authenticated
  using (
    exists (
      select 1 from public.document_templates t
      where t.id = template_id
        and private.is_workspace_member(t.workspace_id)
    )
  );

create policy document_template_versions_insert_workspace
  on public.document_template_versions for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.document_templates t
      where t.id = template_id
        and t.workspace_id = workspace_id
        and (
          t.created_by = private.current_bower_user_id()
          or private.can_manage_workspace_documents(t.workspace_id)
        )
    )
  );

create policy workspace_document_settings_select
  on public.workspace_document_settings for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy workspace_document_settings_insert
  on public.workspace_document_settings for insert to authenticated
  with check (
    updated_by = private.current_bower_user_id()
    and private.can_manage_workspace_documents(workspace_id)
  );

create policy workspace_document_settings_update
  on public.workspace_document_settings for update to authenticated
  using (private.can_manage_workspace_documents(workspace_id))
  with check (private.can_manage_workspace_documents(workspace_id));

create policy document_deliveries_select_workspace
  on public.document_deliveries for select to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy document_deliveries_insert_workspace
  on public.document_deliveries for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy document_deliveries_update_workspace
  on public.document_deliveries for update to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  )
  with check (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  );

create policy document_delivery_events_select_workspace
  on public.document_delivery_events for select to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1
      from public.document_deliveries dd
      join public.documents d on d.id = dd.document_id
      where dd.id = delivery_id
        and dd.workspace_id = workspace_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy document_delivery_events_insert_workspace
  on public.document_delivery_events for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.document_deliveries dd
      join public.documents d on d.id = dd.document_id
      where dd.id = delivery_id
        and dd.workspace_id = workspace_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy esign_requests_select_workspace
  on public.esign_requests for select to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy esign_requests_insert_workspace
  on public.esign_requests for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and document_version_id is not null
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy esign_requests_update_workspace
  on public.esign_requests for update to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  )
  with check (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  );

create policy esign_events_select_workspace
  on public.esign_events for select to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.esign_requests r
      where r.id = request_id
        and r.workspace_id = workspace_id
        and (
          r.document_id is null
          or exists (
            select 1 from public.documents d
            where d.id = r.document_id
              and d.workspace_id = workspace_id
              and (
                d.tenant_id is null
                or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
              )
          )
        )
    )
  );

comment on table public.document_versions is
  'Immutable, workspace-scoped document versions. Editable content is encrypted in content_ciphertext; uploaded files are private Storage objects.';
comment on table public.document_templates is
  'Workspace-owned templates created and saved by customers. No Bower-provided template records are seeded.';
comment on table public.document_categories is
  'Workspace-owned document categories. No built-in categories are seeded.';
comment on table public.workspace_document_settings is
  'Workspace-configurable document formats, size limits, retention and export preferences. No default settings rows are seeded.';
comment on table public.document_deliveries is
  'Version-specific delivery attempts and recipient status for workspace documents.';
comment on table public.esign_requests is
  'Signature requests bind to one immutable document version and its SHA-256 content hash.';

commit;

notify pgrst, 'reload schema';
;
$function$;

revoke all on function private.is_ciphertext_envelope(text) from public, anon;
grant execute on function private.is_ciphertext_envelope(text) to authenticated, service_role;

alter table public.documents
  drop constraint if exists documents_name_ciphertext_check,
  drop constraint if exists documents_notes_ciphertext_check,
  add constraint documents_name_ciphertext_check
    check (private.is_ciphertext_envelope(name)),
  add constraint documents_notes_ciphertext_check
    check (notes is null or private.is_ciphertext_envelope(notes));

alter table public.document_versions
  add constraint document_versions_file_name_ciphertext_check
    check (file_name is null or private.is_ciphertext_envelope(file_name)),
  add constraint document_versions_content_ciphertext_check
    check (content_ciphertext is null or private.is_ciphertext_envelope(content_ciphertext)),
  add constraint document_versions_note_ciphertext_check
    check (version_note is null or private.is_ciphertext_envelope(version_note));

alter table public.document_template_versions
  add constraint document_template_versions_content_ciphertext_check
    check (private.is_ciphertext_envelope(content_ciphertext)),
  add constraint document_template_versions_note_ciphertext_check
    check (version_note is null or private.is_ciphertext_envelope(version_note));

alter table public.document_deliveries
  add constraint document_deliveries_email_ciphertext_check
    check (recipient_email is null or private.is_ciphertext_envelope(recipient_email)),
  add constraint document_deliveries_phone_ciphertext_check
    check (recipient_phone is null or private.is_ciphertext_envelope(recipient_phone));

alter table public.esign_requests
  add constraint esign_requests_signer_name_ciphertext_check
    check (signer_name is null or private.is_ciphertext_envelope(signer_name)),
  add constraint esign_requests_signer_email_ciphertext_check
    check (signer_email is null or private.is_ciphertext_envelope(signer_email)),
  add constraint esign_requests_signer_ip_ciphertext_check
    check (signer_ip is null or private.is_ciphertext_envelope(signer_ip)),
  add constraint esign_requests_signer_agent_ciphertext_check
    check (signer_agent is null or private.is_ciphertext_envelope(signer_agent)),
  add constraint esign_requests_signed_docx_ciphertext_check
    check (signed_docx is null or private.is_ciphertext_envelope(signed_docx));

alter table public.esign_events
  add constraint esign_events_name_ciphertext_check
    check (name is null or private.is_ciphertext_envelope(name)),
  add constraint esign_events_email_ciphertext_check
    check (email is null or private.is_ciphertext_envelope(email)),
  add constraint esign_events_ip_ciphertext_check
    check (ip is null or private.is_ciphertext_envelope(ip)),
  add constraint esign_events_user_agent_ciphertext_check
    check (user_agent is null or private.is_ciphertext_envelope(user_agent));

-- Workspace document permission helper. Workspace owners/admins/managers
-- manage workspace-wide categories, templates and settings; every active
-- member may create and maintain their own documents.
create or replace function private.can_manage_workspace_documents(target_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select exists (
    select 1
    from public.workspace_memberships wm
    where wm.workspace_id = target_workspace_id
      and wm.user_id = private.current_bower_user_id()
      and wm.status = 'active'
      and wm.accepted_at is not null
      and wm.role in ('owner', 'admin', 'manager')
  );
$function$;

revoke all on function private.can_manage_workspace_documents(uuid) from public, anon;
grant execute on function private.can_manage_workspace_documents(uuid) to authenticated, service_role;

-- Derive legacy-linked documents into the correct workspace, but never use
-- documents.user_id as an access grant for a company-owned property.
create or replace function private.prepare_workspace_document()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_workspace_id uuid;
  v_property_id uuid;
  v_unit_property_id uuid;
  v_is_service_role boolean := coalesce(auth.jwt() ->> 'role', '') = 'service_role';
begin
  if tg_op = 'INSERT' then
    if new.created_by is null then new.created_by := v_actor; end if;
    if new.user_id is null then new.user_id := coalesce(new.created_by, v_actor); end if;
    if new.updated_by is null then new.updated_by := coalesce(new.created_by, v_actor); end if;

    if new.tenant_id is not null then
      select t.property_id, t.unit_id into v_property_id, v_unit_property_id
      from public.tenants t
      where t.id = new.tenant_id;
      if not found then
        raise exception 'document_tenant_not_found' using errcode = '23503';
      end if;
      if new.property_id is null then new.property_id := v_property_id; end if;
      if new.unit_id is null then new.unit_id := v_unit_property_id; end if;
    end if;

    if new.property_id is null and new.unit_id is not null then
      select u.property_id into new.property_id
      from public.property_units u where u.id = new.unit_id;
    end if;

    if new.management_arrangement_id is not null and new.property_id is null then
      select a.property_id into new.property_id
      from public.property_management_arrangements a
      where a.id = new.management_arrangement_id;
      if new.property_id is null then
        raise exception 'document_management_arrangement_not_found' using errcode = '23503';
      end if;
    end if;

    if new.workspace_id is null and new.property_id is not null then
      select p.workspace_id into new.workspace_id
      from public.properties p where p.id = new.property_id;
    end if;

    if new.workspace_id is null and new.managed_landlord_id is not null then
      select w.id into new.workspace_id
      from public.managed_landlords ml
      left join public.workspaces w
        on w.workspace_type = 'company' and w.company_id = ml.company_id
      where ml.id = new.managed_landlord_id;
    end if;

    if new.workspace_id is null then
      select w.id into new.workspace_id
      from public.workspaces w
      where w.workspace_type = 'personal'
        and w.owner_user_id = coalesce(new.created_by, new.user_id);
    end if;

    if new.workspace_id is null then
      raise exception 'document_workspace_required' using errcode = '23502';
    end if;
  else
    new.workspace_id := old.workspace_id;
    new.created_by := old.created_by;
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    new.updated_by := v_actor;
    new.updated_at := now();
  end if;

  if new.unit_id is not null then
    select u.property_id into v_unit_property_id
    from public.property_units u where u.id = new.unit_id;
    if v_unit_property_id is null or v_unit_property_id is distinct from new.property_id then
      raise exception 'document_unit_must_belong_to_linked_property' using errcode = '23514';
    end if;
  end if;

  if new.management_arrangement_id is not null and not exists (
    select 1 from public.property_management_arrangements a
    where a.id = new.management_arrangement_id
      and a.property_id = new.property_id
  ) then
    raise exception 'document_management_arrangement_must_belong_to_linked_property' using errcode = '23514';
  end if;

  if new.category_id is not null and not exists (
    select 1 from public.document_categories c
    where c.id = new.category_id and c.workspace_id = new.workspace_id
  ) then
    raise exception 'document_category_workspace_mismatch' using errcode = '23514';
  end if;

  if new.source_template_id is not null and not exists (
    select 1 from public.document_templates t
    where t.id = new.source_template_id and t.workspace_id = new.workspace_id
  ) then
    raise exception 'document_template_workspace_mismatch' using errcode = '23514';
  end if;

  if not v_is_service_role and new.managed_landlord_id is not null and not exists (
    select 1 from public.managed_landlords ml
    where ml.id = new.managed_landlord_id
      and (
        ml.user_id = v_actor
        or (ml.company_id is not null and public.is_company_member(ml.company_id, v_actor))
      )
  ) then
    raise exception 'document_landlord_access_required' using errcode = '42501';
  end if;

  if not v_is_service_role then
    if tg_op = 'INSERT' then
      if new.created_by is distinct from v_actor then
        raise exception 'document_creator_must_be_current_user' using errcode = '42501';
      end if;
      if not private.is_workspace_member(new.workspace_id) then
        raise exception 'document_workspace_membership_required' using errcode = '42501';
      end if;
    end if;

    if new.property_id is not null and not (
      private.can_access_property(new.property_id)
      or private.can_view_legal_owner_property(new.property_id)
    ) then
      raise exception 'document_property_access_required' using errcode = '42501';
    end if;

    if new.tenant_id is not null and not private.can_access_property_service(
      new.property_id, new.unit_id, array['tenant_relations']::text[]
    ) then
      raise exception 'document_tenant_service_access_required' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$function$;

revoke all on function private.prepare_workspace_document() from public, anon, authenticated;
drop trigger if exists prepare_workspace_document_before_write on public.documents;
create trigger prepare_workspace_document_before_write
  before insert or update on public.documents
  for each row execute function private.prepare_workspace_document();

-- Version rows belong to one document/workspace, are sequential and have an
-- opaque workspace/document/version storage key. Only upload state may change.
create or replace function private.guard_document_version_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_workspace_id uuid;
  v_next_version integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.document_id::text, 9132));

  select d.workspace_id into v_workspace_id
  from public.documents d where d.id = new.document_id;
  if v_workspace_id is null or v_workspace_id is distinct from new.workspace_id then
    raise exception 'document_version_workspace_mismatch' using errcode = '23514';
  end if;

  select coalesce(max(v.version_number), 0) + 1 into v_next_version
  from public.document_versions v where v.document_id = new.document_id;
  if new.version_number is distinct from v_next_version then
    raise exception 'document_version_number_must_be_sequential' using errcode = '23514';
  end if;

  if new.storage_path is not null and (
    split_part(new.storage_path, '/', 1) <> new.workspace_id::text
    or split_part(new.storage_path, '/', 2) <> new.document_id::text
    or split_part(new.storage_path, '/', 3) <> new.id::text
  ) then
    raise exception 'document_storage_path_scope_mismatch' using errcode = '23514';
  end if;

  if new.created_by is null then new.created_by := private.current_bower_user_id(); end if;
  return new;
end;
$function$;

create or replace function private.guard_document_version_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if tg_op = 'DELETE' then
    raise exception 'document_versions_are_immutable' using errcode = '42501';
  end if;

  if (to_jsonb(new) - array['storage_status', 'storage_uploaded_at'])
       is distinct from
     (to_jsonb(old) - array['storage_status', 'storage_uploaded_at']) then
    raise exception 'document_versions_are_immutable' using errcode = '42501';
  end if;

  if old.storage_status = 'stored' and new.storage_status <> 'stored' then
    raise exception 'stored_document_version_cannot_be_reopened' using errcode = '42501';
  end if;
  if new.storage_status = 'stored' and new.storage_uploaded_at is null then
    new.storage_uploaded_at := now();
  end if;
  return new;
end;
$function$;

create or replace function private.guard_document_current_version()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_workspace_id uuid;
  v_document_id uuid;
  v_new_number integer;
  v_old_number integer;
begin
  if new.current_version_id is not distinct from old.current_version_id then
    return new;
  end if;
  if new.current_version_id is null then
    raise exception 'document_current_version_cannot_be_cleared' using errcode = '23514';
  end if;

  select v.workspace_id, v.document_id, v.version_number
    into v_workspace_id, v_document_id, v_new_number
  from public.document_versions v
  where v.id = new.current_version_id;

  if v_document_id is distinct from new.id or v_workspace_id is distinct from new.workspace_id then
    raise exception 'document_current_version_mismatch' using errcode = '23514';
  end if;

  if old.current_version_id is not null then
    select v.version_number into v_old_number
    from public.document_versions v where v.id = old.current_version_id;
    if v_new_number <= v_old_number then
      raise exception 'document_current_version_must_advance' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$function$;

create or replace function private.guard_document_template_version_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_workspace_id uuid;
  v_next_version integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.template_id::text, 9133));

  select t.workspace_id into v_workspace_id
  from public.document_templates t where t.id = new.template_id;
  if v_workspace_id is null or v_workspace_id is distinct from new.workspace_id then
    raise exception 'document_template_version_workspace_mismatch' using errcode = '23514';
  end if;

  select coalesce(max(v.version_number), 0) + 1 into v_next_version
  from public.document_template_versions v where v.template_id = new.template_id;
  if new.version_number is distinct from v_next_version then
    raise exception 'document_template_version_number_must_be_sequential' using errcode = '23514';
  end if;

  if new.created_by is null then new.created_by := private.current_bower_user_id(); end if;
  return new;
end;
$function$;

create or replace function private.guard_document_template_version_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  raise exception 'document_template_versions_are_immutable' using errcode = '42501';
end;
$function$;

create or replace function private.guard_document_template_current_version()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_workspace_id uuid;
  v_template_id uuid;
  v_new_number integer;
  v_old_number integer;
begin
  if new.current_version_id is not distinct from old.current_version_id then
    return new;
  end if;
  if new.current_version_id is null then
    raise exception 'document_template_current_version_cannot_be_cleared' using errcode = '23514';
  end if;

  select v.workspace_id, v.template_id, v.version_number
    into v_workspace_id, v_template_id, v_new_number
  from public.document_template_versions v
  where v.id = new.current_version_id;

  if v_template_id is distinct from new.id or v_workspace_id is distinct from new.workspace_id then
    raise exception 'document_template_current_version_mismatch' using errcode = '23514';
  end if;

  if old.current_version_id is not null then
    select v.version_number into v_old_number
    from public.document_template_versions v where v.id = old.current_version_id;
    if v_new_number <= v_old_number then
      raise exception 'document_template_current_version_must_advance' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$function$;

create or replace function private.guard_document_category_workspace_identity()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if tg_op = 'UPDATE' then
    if new.workspace_id is distinct from old.workspace_id then
      raise exception 'document_category_workspace_is_immutable' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

create or replace function private.guard_document_template_workspace_links()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if tg_op = 'UPDATE' then
    if new.workspace_id is distinct from old.workspace_id then
      raise exception 'document_template_workspace_is_immutable' using errcode = '42501';
    end if;
  end if;

  if new.category_id is not null and not exists (
    select 1 from public.document_categories c
    where c.id = new.category_id and c.workspace_id = new.workspace_id
  ) then
    raise exception 'document_template_category_workspace_mismatch' using errcode = '23514';
  end if;

  if new.source_document_id is not null and not exists (
    select 1 from public.documents d
    where d.id = new.source_document_id and d.workspace_id = new.workspace_id
  ) then
    raise exception 'document_template_source_workspace_mismatch' using errcode = '23514';
  end if;

  new.updated_at := now();
  return new;
end;
$function$;

create or replace function private.guard_workspace_document_settings_identity()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if tg_op = 'UPDATE' then
    if new.workspace_id is distinct from old.workspace_id then
      raise exception 'workspace_document_settings_identity_is_immutable' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

create or replace function private.guard_document_delivery_binding()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_workspace_id uuid;
  v_document_id uuid;
begin
  select v.workspace_id, v.document_id
    into v_workspace_id, v_document_id
  from public.document_versions v
  where v.id = new.document_version_id;

  if v_document_id is distinct from new.document_id or v_workspace_id is distinct from new.workspace_id then
    raise exception 'document_delivery_version_binding_mismatch' using errcode = '23514';
  end if;

  if tg_op = 'UPDATE' then
    if (
      new.workspace_id is distinct from old.workspace_id
      or new.document_id is distinct from old.document_id
      or new.document_version_id is distinct from old.document_version_id
      or new.channel is distinct from old.channel
      or new.recipient_user_id is distinct from old.recipient_user_id
      or new.recipient_email is distinct from old.recipient_email
      or new.recipient_phone is distinct from old.recipient_phone
      or new.created_by is distinct from old.created_by
    ) then
      raise exception 'document_delivery_identity_is_immutable' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end;
$function$;

create or replace function private.guard_esign_document_version_binding()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_workspace_id uuid;
  v_document_id uuid;
  v_content_hash text;
begin
  if new.document_version_id is not null then
    select v.workspace_id, v.document_id, v.content_hash
      into v_workspace_id, v_document_id, v_content_hash
    from public.document_versions v
    where v.id = new.document_version_id;

    if v_document_id is distinct from new.document_id
       or v_workspace_id is distinct from new.workspace_id then
      raise exception 'esign_document_version_binding_mismatch' using errcode = '23514';
    end if;

    if new.document_hash is distinct from v_content_hash then
      raise exception 'esign_document_hash_must_match_immutable_version' using errcode = '23514';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    if old.document_version_id is not null then
      if new.document_version_id is distinct from old.document_version_id
         or new.document_id is distinct from old.document_id
         or new.workspace_id is distinct from old.workspace_id
         or new.document_hash is distinct from old.document_hash then
        raise exception 'esign_request_document_version_is_immutable' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$function$;

create or replace function private.prepare_document_delivery_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_workspace_id uuid;
  v_is_service_role boolean := coalesce(auth.jwt() ->> 'role', '') = 'service_role';
begin
  select d.workspace_id into v_workspace_id
  from public.document_deliveries d where d.id = new.delivery_id;

  if v_workspace_id is null then
    raise exception 'document_delivery_not_found' using errcode = '23503';
  end if;
  if new.workspace_id is distinct from v_workspace_id then
    raise exception 'document_delivery_event_workspace_mismatch' using errcode = '23514';
  end if;
  if not v_is_service_role then
    if new.created_by is null then new.created_by := private.current_bower_user_id(); end if;
    if new.created_by is distinct from private.current_bower_user_id()
       or not private.is_workspace_member(v_workspace_id) then
      raise exception 'document_delivery_event_access_required' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;

create or replace function private.prepare_esign_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_workspace_id uuid;
begin
  select r.workspace_id into v_workspace_id
  from public.esign_requests r where r.id = new.request_id;

  if v_workspace_id is null then
    raise exception 'esign_request_not_found' using errcode = '23503';
  end if;
  if new.workspace_id is distinct from v_workspace_id then
    raise exception 'esign_event_workspace_mismatch' using errcode = '23514';
  end if;
  return new;
end;
$function$;

create or replace function private.guard_document_delivery_event_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  raise exception 'document_delivery_events_are_immutable' using errcode = '42501';
end;
$function$;

create or replace function private.guard_esign_event_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  raise exception 'esign_events_are_immutable' using errcode = '42501';
end;
$function$;

revoke all on function private.guard_document_category_workspace_identity() from public, anon, authenticated;
revoke all on function private.guard_document_template_workspace_links() from public, anon, authenticated;
revoke all on function private.guard_workspace_document_settings_identity() from public, anon, authenticated;
revoke all on function private.prepare_document_delivery_event() from public, anon, authenticated;
revoke all on function private.prepare_esign_event() from public, anon, authenticated;
revoke all on function private.guard_document_version_insert() from public, anon, authenticated;
revoke all on function private.guard_document_version_mutation() from public, anon, authenticated;
revoke all on function private.guard_document_current_version() from public, anon, authenticated;
revoke all on function private.guard_document_template_version_insert() from public, anon, authenticated;
revoke all on function private.guard_document_template_version_immutable() from public, anon, authenticated;
revoke all on function private.guard_document_template_current_version() from public, anon, authenticated;
revoke all on function private.guard_document_delivery_binding() from public, anon, authenticated;
revoke all on function private.guard_esign_document_version_binding() from public, anon, authenticated;
revoke all on function private.guard_document_delivery_event_immutable() from public, anon, authenticated;
revoke all on function private.guard_esign_event_immutable() from public, anon, authenticated;

drop trigger if exists guard_document_category_workspace_identity on public.document_categories;
create trigger guard_document_category_workspace_identity
  before insert or update on public.document_categories
  for each row execute function private.guard_document_category_workspace_identity();

drop trigger if exists guard_document_template_workspace_links on public.document_templates;
create trigger guard_document_template_workspace_links
  before insert or update on public.document_templates
  for each row execute function private.guard_document_template_workspace_links();

drop trigger if exists guard_workspace_document_settings_identity on public.workspace_document_settings;
create trigger guard_workspace_document_settings_identity
  before insert or update on public.workspace_document_settings
  for each row execute function private.guard_workspace_document_settings_identity();

drop trigger if exists prepare_document_delivery_event on public.document_delivery_events;
create trigger prepare_document_delivery_event
  before insert on public.document_delivery_events
  for each row execute function private.prepare_document_delivery_event();

drop trigger if exists prepare_esign_event on public.esign_events;
create trigger prepare_esign_event
  before insert on public.esign_events
  for each row execute function private.prepare_esign_event();

drop trigger if exists guard_document_version_insert on public.document_versions;
create trigger guard_document_version_insert
  before insert on public.document_versions
  for each row execute function private.guard_document_version_insert();

drop trigger if exists guard_document_version_immutable on public.document_versions;
create trigger guard_document_version_immutable
  before update or delete on public.document_versions
  for each row execute function private.guard_document_version_mutation();

drop trigger if exists guard_document_current_version on public.documents;
create trigger guard_document_current_version
  before update of current_version_id on public.documents
  for each row execute function private.guard_document_current_version();

drop trigger if exists guard_document_template_version_insert on public.document_template_versions;
create trigger guard_document_template_version_insert
  before insert on public.document_template_versions
  for each row execute function private.guard_document_template_version_insert();

drop trigger if exists guard_document_template_version_immutable on public.document_template_versions;
create trigger guard_document_template_version_immutable
  before update or delete on public.document_template_versions
  for each row execute function private.guard_document_template_version_immutable();

drop trigger if exists guard_document_template_current_version on public.document_templates;
create trigger guard_document_template_current_version
  before update of current_version_id on public.document_templates
  for each row execute function private.guard_document_template_current_version();

drop trigger if exists guard_document_delivery_binding on public.document_deliveries;
create trigger guard_document_delivery_binding
  before insert or update of workspace_id, document_id, document_version_id on public.document_deliveries
  for each row execute function private.guard_document_delivery_binding();

drop trigger if exists guard_esign_document_version_binding on public.esign_requests;
create trigger guard_esign_document_version_binding
  before insert or update on public.esign_requests
  for each row execute function private.guard_esign_document_version_binding();

drop trigger if exists guard_document_delivery_event_immutable on public.document_delivery_events;
create trigger guard_document_delivery_event_immutable
  before update or delete on public.document_delivery_events
  for each row execute function private.guard_document_delivery_event_immutable();

drop trigger if exists guard_esign_event_immutable on public.esign_events;
create trigger guard_esign_event_immutable
  before update or delete on public.esign_events
  for each row execute function private.guard_esign_event_immutable();

-- Replace user_id-only document access with workspace-scoped access. Legal
-- owners may read property-level documents, never tenant-specific documents.
drop policy if exists "Users can delete their own documents" on public.documents;
drop policy if exists "Users can insert their own documents" on public.documents;
drop policy if exists "Users can update their own documents" on public.documents;
drop policy if exists "Users can view their own documents" on public.documents;
drop policy if exists documents_manage_property_access on public.documents;
drop policy if exists documents_select_property_access on public.documents;

alter table public.documents enable row level security;
alter table public.document_categories enable row level security;
alter table public.document_templates enable row level security;
alter table public.document_template_versions enable row level security;
alter table public.document_versions enable row level security;
alter table public.workspace_document_settings enable row level security;
alter table public.document_deliveries enable row level security;
alter table public.document_delivery_events enable row level security;
alter table public.esign_requests enable row level security;
alter table public.esign_events enable row level security;

create policy documents_select_workspace
  on public.documents for select to authenticated
  using (
    (
      private.is_workspace_member(workspace_id)
      and (
        tenant_id is null
        or private.can_access_property_service(property_id, unit_id, array['tenant_relations']::text[])
      )
    )
    or (
      property_id is not null
      and tenant_id is null
      and management_arrangement_id is null
      and private.can_view_legal_owner_property(property_id)
    )
  );

create policy documents_insert_workspace
  on public.documents for insert to authenticated
  with check (
    private.is_workspace_member(workspace_id)
    and created_by = private.current_bower_user_id()
    and (property_id is null or private.can_access_property(property_id) or private.can_view_legal_owner_property(property_id))
    and (
      tenant_id is null
      or private.can_access_property_service(property_id, unit_id, array['tenant_relations']::text[])
    )
  );

create policy documents_update_workspace
  on public.documents for update to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and (
      tenant_id is null
      or private.can_access_property_service(property_id, unit_id, array['tenant_relations']::text[])
    )
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  )
  with check (
    private.is_workspace_member(workspace_id)
    and (
      tenant_id is null
      or private.can_access_property_service(property_id, unit_id, array['tenant_relations']::text[])
    )
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  );

create policy document_versions_select_workspace
  on public.document_versions for select to authenticated
  using (
    exists (
      select 1 from public.documents d
      where d.id = document_id
        and (
          (
            private.is_workspace_member(d.workspace_id)
            and (
              d.tenant_id is null
              or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
            )
          )
          or (
            d.property_id is not null
            and d.tenant_id is null
            and d.management_arrangement_id is null
            and private.can_view_legal_owner_property(d.property_id)
          )
        )
    )
  );

create policy document_versions_insert_workspace
  on public.document_versions for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id and d.workspace_id = workspace_id
        and (
          d.created_by = private.current_bower_user_id()
          or private.can_manage_workspace_documents(d.workspace_id)
        )
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy document_versions_update_upload_state
  on public.document_versions for update to authenticated
  using (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  )
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy document_categories_select_workspace
  on public.document_categories for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy document_categories_insert_workspace
  on public.document_categories for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
  );

create policy document_categories_update_workspace
  on public.document_categories for update to authenticated
  using (private.can_manage_workspace_documents(workspace_id))
  with check (private.can_manage_workspace_documents(workspace_id));

create policy document_templates_select_workspace
  on public.document_templates for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy document_templates_insert_workspace
  on public.document_templates for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
  );

create policy document_templates_update_workspace
  on public.document_templates for update to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  )
  with check (
    private.is_workspace_member(workspace_id)
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  );

create policy document_template_versions_select_workspace
  on public.document_template_versions for select to authenticated
  using (
    exists (
      select 1 from public.document_templates t
      where t.id = template_id
        and private.is_workspace_member(t.workspace_id)
    )
  );

create policy document_template_versions_insert_workspace
  on public.document_template_versions for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.document_templates t
      where t.id = template_id
        and t.workspace_id = workspace_id
        and (
          t.created_by = private.current_bower_user_id()
          or private.can_manage_workspace_documents(t.workspace_id)
        )
    )
  );

create policy workspace_document_settings_select
  on public.workspace_document_settings for select to authenticated
  using (private.is_workspace_member(workspace_id));

create policy workspace_document_settings_insert
  on public.workspace_document_settings for insert to authenticated
  with check (
    updated_by = private.current_bower_user_id()
    and private.can_manage_workspace_documents(workspace_id)
  );

create policy workspace_document_settings_update
  on public.workspace_document_settings for update to authenticated
  using (private.can_manage_workspace_documents(workspace_id))
  with check (private.can_manage_workspace_documents(workspace_id));

create policy document_deliveries_select_workspace
  on public.document_deliveries for select to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy document_deliveries_insert_workspace
  on public.document_deliveries for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy document_deliveries_update_workspace
  on public.document_deliveries for update to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  )
  with check (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  );

create policy document_delivery_events_select_workspace
  on public.document_delivery_events for select to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1
      from public.document_deliveries dd
      join public.documents d on d.id = dd.document_id
      where dd.id = delivery_id
        and dd.workspace_id = workspace_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy document_delivery_events_insert_workspace
  on public.document_delivery_events for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.document_deliveries dd
      join public.documents d on d.id = dd.document_id
      where dd.id = delivery_id
        and dd.workspace_id = workspace_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy esign_requests_select_workspace
  on public.esign_requests for select to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy esign_requests_insert_workspace
  on public.esign_requests for insert to authenticated
  with check (
    created_by = private.current_bower_user_id()
    and private.is_workspace_member(workspace_id)
    and document_version_id is not null
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
  );

create policy esign_requests_update_workspace
  on public.esign_requests for update to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  )
  with check (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.workspace_id = workspace_id
        and (
          d.tenant_id is null
          or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
        )
    )
    and (
      created_by = private.current_bower_user_id()
      or private.can_manage_workspace_documents(workspace_id)
    )
  );

create policy esign_events_select_workspace
  on public.esign_events for select to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.esign_requests r
      where r.id = request_id
        and r.workspace_id = workspace_id
        and (
          r.document_id is null
          or exists (
            select 1 from public.documents d
            where d.id = r.document_id
              and d.workspace_id = workspace_id
              and (
                d.tenant_id is null
                or private.can_access_property_service(d.property_id, d.unit_id, array['tenant_relations']::text[])
              )
          )
        )
    )
  );

comment on table public.document_versions is
  'Immutable, workspace-scoped document versions. Editable content is encrypted in content_ciphertext; uploaded files are private Storage objects.';
comment on table public.document_templates is
  'Workspace-owned templates created and saved by customers. No Bower-provided template records are seeded.';
comment on table public.document_categories is
  'Workspace-owned document categories. No built-in categories are seeded.';
comment on table public.workspace_document_settings is
  'Workspace-configurable document formats, size limits, retention and export preferences. No default settings rows are seeded.';
comment on table public.document_deliveries is
  'Version-specific delivery attempts and recipient status for workspace documents.';
comment on table public.esign_requests is
  'Signature requests bind to one immutable document version and its SHA-256 content hash.';

commit;

notify pgrst, 'reload schema';
