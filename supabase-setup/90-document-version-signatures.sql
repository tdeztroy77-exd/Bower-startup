-- 90-document-version-signatures.sql
-- Bind every new signing request to one immutable document revision and store
-- the signed output as a new immutable document version.

begin;

do $preflight$
begin
  if to_regclass('public.document_versions') is null
     or to_regclass('public.documents') is null then
    raise exception 'Document migration 89 must be applied before signature migration 90';
  end if;
end;
$preflight$;

alter table public.esign_requests
  alter column user_id drop not null,
  alter column tenant_id drop not null,
  alter column template_id drop not null,
  add column if not exists workspace_id uuid,
  add column if not exists document_id uuid,
  add column if not exists document_version_id uuid,
  add column if not exists signed_document_version_id uuid,
  add column if not exists fields_ciphertext text,
  add column if not exists signer_name_ciphertext text,
  add column if not exists signer_email_ciphertext text,
  add column if not exists signer_ip_ciphertext text,
  add column if not exists signer_agent_ciphertext text,
  add column if not exists source_document_hash text,
  add column if not exists signed_document_hash text,
  add column if not exists electronic_consent_at timestamptz,
  add column if not exists electronic_consent_version text,
  add column if not exists electronic_consent_text_hash text;

alter table public.esign_requests
  drop constraint if exists esign_requests_tenant_id_fkey,
  drop constraint if exists esign_requests_user_id_fkey;

alter table public.esign_requests
  add constraint esign_requests_tenant_id_fkey
    foreign key (tenant_id) references public.tenants(id) on delete set null,
  add constraint esign_requests_user_id_fkey
    foreign key (user_id) references auth.users(id) on delete set null;

alter table public.esign_requests
  add constraint esign_requests_fields_ciphertext_check
    check (fields_ciphertext is null or fields_ciphertext ~ '^v[0-9A-Za-z_-]+:'),
  add constraint esign_requests_signer_name_ciphertext_check
    check (signer_name_ciphertext is null or signer_name_ciphertext ~ '^v[0-9A-Za-z_-]+:'),
  add constraint esign_requests_signer_email_ciphertext_check
    check (signer_email_ciphertext is null or signer_email_ciphertext ~ '^v[0-9A-Za-z_-]+:'),
  add constraint esign_requests_signer_ip_ciphertext_check
    check (signer_ip_ciphertext is null or signer_ip_ciphertext ~ '^v[0-9A-Za-z_-]+:'),
  add constraint esign_requests_signer_agent_ciphertext_check
    check (signer_agent_ciphertext is null or signer_agent_ciphertext ~ '^v[0-9A-Za-z_-]+:'),
  add constraint esign_requests_source_hash_check
    check (source_document_hash is null or (length(source_document_hash) = 64 and source_document_hash ~ '^[0-9a-f]{64}')),
  add constraint esign_requests_signed_hash_check
    check (signed_document_hash is null or (length(signed_document_hash) = 64 and signed_document_hash ~ '^[0-9a-f]{64}')),
  add constraint esign_requests_consent_hash_check
    check (electronic_consent_text_hash is null or (length(electronic_consent_text_hash) = 64 and electronic_consent_text_hash ~ '^[0-9a-f]{64}')),
  add constraint esign_requests_document_binding_check
    check (
      (workspace_id is null and document_id is null and document_version_id is null)
      or (
        workspace_id is not null
        and document_id is not null
        and document_version_id is not null
        and fields_ciphertext is not null
        and signer_email_ciphertext is not null
        and fields is not null
        and fields = '{}'::jsonb
        and signer_name is null
        and signer_email is null
        and signer_ip is null
        and signer_agent is null
      )
    ),
  add constraint esign_requests_signed_version_requires_source_check
    check (signed_document_version_id is null or document_version_id is not null),
  add constraint esign_requests_new_signed_record_check
    check (
      document_version_id is null
      or status <> 'signed'
      or (
        signed_document_version_id is not null
        and fields_ciphertext is not null
        and signer_name_ciphertext is not null
        and signer_email_ciphertext is not null
        and signer_ip_ciphertext is not null
        and source_document_hash is not null
        and signed_document_hash is not null
        and electronic_consent_at is not null
        and electronic_consent_text_hash is not null
        and signed_at is not null
        and nullif(btrim(electronic_consent_version), '') is not null
      )
    );

do $foreign_keys$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.esign_requests'::regclass
      and conname = 'esign_requests_workspace_document_fk'
  ) then
    alter table public.esign_requests
      add constraint esign_requests_workspace_document_fk
      foreign key (workspace_id, document_id)
      references public.documents(workspace_id, id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.esign_requests'::regclass
      and conname = 'esign_requests_source_version_fk'
  ) then
    alter table public.esign_requests
      add constraint esign_requests_source_version_fk
      foreign key (workspace_id, document_version_id)
      references public.document_versions(workspace_id, id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.esign_requests'::regclass
      and conname = 'esign_requests_signed_version_fk'
  ) then
    alter table public.esign_requests
      add constraint esign_requests_signed_version_fk
      foreign key (workspace_id, signed_document_version_id)
      references public.document_versions(workspace_id, id) on delete restrict;
  end if;
end;
$foreign_keys$;

create index if not exists esign_requests_workspace_document_created_idx
  on public.esign_requests(workspace_id, document_id, created_at desc)
  where workspace_id is not null;

create index if not exists esign_requests_source_version_idx
  on public.esign_requests(document_version_id)
  where document_version_id is not null;

create index if not exists esign_requests_signed_version_idx
  on public.esign_requests(signed_document_version_id)
  where signed_document_version_id is not null;

-- Legacy name/email/IP/agent and JSON fields remain for old requests. New
-- requests write only these authenticated-encryption envelope columns.
alter table public.esign_events
  add column if not exists name_ciphertext text,
  add column if not exists email_ciphertext text,
  add column if not exists ip_ciphertext text,
  add column if not exists user_agent_ciphertext text;

alter table public.esign_events
  add constraint esign_events_name_ciphertext_check
    check (name_ciphertext is null or name_ciphertext ~ '^v[0-9A-Za-z_-]+:'),
  add constraint esign_events_email_ciphertext_check
    check (email_ciphertext is null or email_ciphertext ~ '^v[0-9A-Za-z_-]+:'),
  add constraint esign_events_ip_ciphertext_check
    check (ip_ciphertext is null or ip_ciphertext ~ '^v[0-9A-Za-z_-]+:'),
  add constraint esign_events_user_agent_ciphertext_check
    check (user_agent_ciphertext is null or user_agent_ciphertext ~ '^v[0-9A-Za-z_-]+:');

create or replace function private.guard_esign_document_version_binding()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_source_workspace uuid;
  v_source_document uuid;
  v_source_number integer;
  v_source_hash text;
  v_signed_workspace uuid;
  v_signed_document uuid;
  v_signed_number integer;
  v_signed_storage_path text;
  v_signed_checksum text;
  v_current_consent_version text;
  v_current_consent_hash text;
begin
  if tg_op = 'UPDATE' then
    if (old.user_id is distinct from new.user_id and new.user_id is not null)
       or old.workspace_id is distinct from new.workspace_id
       or old.document_id is distinct from new.document_id
       or old.document_version_id is distinct from new.document_version_id
       or old.token_hash is distinct from new.token_hash
       or old.fields_ciphertext is distinct from new.fields_ciphertext then
      raise exception 'esign_request_identity_and_source_version_are_immutable' using errcode = '42501';
    end if;

    if old.signed_document_version_id is not null
       and old.signed_document_version_id is distinct from new.signed_document_version_id then
      raise exception 'esign_signed_document_version_is_immutable' using errcode = '42501';
    end if;

    if (old.source_document_hash is not null and old.source_document_hash is distinct from new.source_document_hash)
       or (old.signed_document_hash is not null and old.signed_document_hash is distinct from new.signed_document_hash)
       or (old.signer_name_ciphertext is not null and old.signer_name_ciphertext is distinct from new.signer_name_ciphertext)
       or (old.signer_email_ciphertext is not null and old.signer_email_ciphertext is distinct from new.signer_email_ciphertext)
       or (old.signer_ip_ciphertext is not null and old.signer_ip_ciphertext is distinct from new.signer_ip_ciphertext)
       or (old.signer_agent_ciphertext is not null and old.signer_agent_ciphertext is distinct from new.signer_agent_ciphertext)
       or (old.electronic_consent_at is not null and old.electronic_consent_at is distinct from new.electronic_consent_at)
       or (old.electronic_consent_version is not null and old.electronic_consent_version is distinct from new.electronic_consent_version)
       or (old.electronic_consent_text_hash is not null and old.electronic_consent_text_hash is distinct from new.electronic_consent_text_hash)
       or (old.signed_at is not null and old.signed_at is distinct from new.signed_at) then
      raise exception 'esign_signer_identity_consent_and_hashes_are_immutable' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'INSERT' and new.document_version_id is not null and new.user_id is null then
    raise exception 'new_version_bound_esign_request_requires_creator' using errcode = '23502';
  end if;

  if new.document_version_id is not null then
    select v.workspace_id, v.document_id, v.version_number, coalesce(v.checksum_sha256, v.content_sha256)
      into v_source_workspace, v_source_document, v_source_number, v_source_hash
      from public.document_versions v
     where v.id = new.document_version_id;

    if not found
       or v_source_workspace is distinct from new.workspace_id
       or v_source_document is distinct from new.document_id then
      raise exception 'esign_source_version_must_match_document_workspace' using errcode = '23503';
    end if;

    if v_source_hash is not null and v_source_hash is distinct from new.source_document_hash then
      raise exception 'esign_source_hash_must_match_immutable_document_version' using errcode = '23514';
    end if;
  end if;

  if new.signed_document_version_id is not null then
    select v.workspace_id, v.document_id, v.version_number, v.storage_path, v.checksum_sha256
      into v_signed_workspace, v_signed_document, v_signed_number, v_signed_storage_path, v_signed_checksum
      from public.document_versions v
     where v.id = new.signed_document_version_id;

    if not found
       or v_signed_workspace is distinct from new.workspace_id
       or v_signed_document is distinct from new.document_id
       or v_signed_number <= v_source_number
       or v_signed_storage_path is null
       or v_signed_checksum is null
       or v_signed_checksum is distinct from new.signed_document_hash then
      raise exception 'esign_signed_version_must_be_a_later_version_of_same_document' using errcode = '23503';
    end if;
  end if;

  if new.document_version_id is not null and new.status = 'signed' then
    select s.esign_consent_version, s.esign_consent_text_sha256
      into v_current_consent_version, v_current_consent_hash
      from public.workspace_document_settings s
     where s.workspace_id = new.workspace_id
       and s.esign_consent_text_ciphertext is not null;

    if not found
       or v_current_consent_version is distinct from new.electronic_consent_version
       or v_current_consent_hash is distinct from new.electronic_consent_text_hash then
      raise exception 'esign_consent_must_match_current_workspace_policy' using errcode = '23514';
    end if;
  end if;

  if tg_op = 'UPDATE' and old.status in ('signed', 'void')
     and new.status is distinct from old.status then
    raise exception 'esign_terminal_status_is_immutable' using errcode = '42501';
  end if;

  return new;
end;
$function$;

revoke all on function private.guard_esign_document_version_binding() from public, anon, authenticated;
drop trigger if exists guard_esign_document_version_binding_before_write on public.esign_requests;
create trigger guard_esign_document_version_binding_before_write
  before insert or update on public.esign_requests
  for each row execute function private.guard_esign_document_version_binding();

create or replace function private.reject_esign_request_delete()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  raise exception 'esign_requests_are_retained_and_must_be_voided_not_deleted' using errcode = '42501';
end;
$function$;

revoke all on function private.reject_esign_request_delete() from public, anon, authenticated;
drop trigger if exists esign_requests_reject_delete on public.esign_requests;
create trigger esign_requests_reject_delete
  before delete on public.esign_requests
  for each row execute function private.reject_esign_request_delete();

create or replace function private.guard_esign_event_pii_storage()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_document_version_id uuid;
begin
  select r.document_version_id
    into v_document_version_id
    from public.esign_requests r
   where r.id = new.request_id;

  if v_document_version_id is not null
     and (new.name is not null or new.email is not null or new.ip is not null or new.user_agent is not null) then
    raise exception 'version_bound_esign_events_must_encrypt_signer_data' using errcode = '42501';
  end if;

  return new;
end;
$function$;

revoke all on function private.guard_esign_event_pii_storage() from public, anon, authenticated;
drop trigger if exists guard_esign_event_pii_storage_before_insert on public.esign_events;
create trigger guard_esign_event_pii_storage_before_insert
  before insert on public.esign_events
  for each row execute function private.guard_esign_event_pii_storage();

create or replace function private.reject_esign_event_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  raise exception 'esign_events_are_immutable' using errcode = '42501';
end;
$function$;

revoke all on function private.reject_esign_event_mutation() from public, anon, authenticated;
drop trigger if exists esign_events_immutable on public.esign_events;
create trigger esign_events_immutable
  before update or delete on public.esign_events
  for each row execute function private.reject_esign_event_mutation();

-- Signing requests and event logs are accessed by trusted server routes only.
-- The public signing URL is resolved by token hash through the service role.
alter table public.esign_requests enable row level security;
alter table public.esign_events enable row level security;

revoke all on public.esign_requests, public.esign_events from public, anon, authenticated;
grant all on public.esign_requests, public.esign_events to service_role;

comment on column public.esign_requests.document_version_id is
  'Exact immutable source document version presented for signature.';
comment on column public.esign_requests.signed_document_version_id is
  'Immutable signed output stored as a later document version of the same document.';
comment on column public.esign_requests.fields_ciphertext is
  'Encrypted signing field values; new requests must not write personal data to legacy JSON fields.';
comment on column public.esign_requests.electronic_consent_at is
  'Timestamp at which the signer explicitly consented to electronic signing.';
comment on column public.esign_requests.electronic_consent_text_hash is
  'SHA-256 hash of the exact workspace-configured consent text accepted by the signer.';
comment on column public.esign_events.name_ciphertext is
  'Encrypted signer name for new signature audit events.';
comment on column public.esign_events.email_ciphertext is
  'Encrypted signer email for new signature audit events.';
comment on column public.esign_events.ip_ciphertext is
  'Encrypted signer IP for new signature audit events.';
comment on column public.esign_events.user_agent_ciphertext is
  'Encrypted signer user agent for new signature audit events.';

create or replace function public.finalize_document_esign(
  p_request_id uuid,
  p_signed_version_id uuid,
  p_signed_storage_path text,
  p_signed_file_size bigint,
  p_signed_checksum text,
  p_original_file_name_ciphertext text,
  p_signer_name_ciphertext text,
  p_signer_ip_ciphertext text,
  p_signer_agent_ciphertext text,
  p_event_name_ciphertext text,
  p_event_email_ciphertext text,
  p_event_ip_ciphertext text,
  p_event_user_agent_ciphertext text,
  p_signed_at timestamptz,
  p_consent_version text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_request public.esign_requests%rowtype;
  v_consent_version text;
  v_document_exists boolean;
  v_next_version integer;
  v_signed_version_id uuid;
begin
  select *
    into v_request
    from public.esign_requests
   where id = p_request_id
   for update;

  if not found
     or v_request.workspace_id is null
     or v_request.document_id is null
     or v_request.document_version_id is null
     or v_request.status not in ('sent', 'viewed')
     or v_request.expires_at <= now() then
    raise exception 'esign_request_is_not_active_or_version_bound' using errcode = '42501';
  end if;

  if v_request.fields_ciphertext is null or v_request.signer_email_ciphertext is null then
    raise exception 'esign_request_encrypted_fields_are_missing' using errcode = '23514';
  end if;

  if p_signed_version_id is null
     or p_signed_file_size is null or p_signed_file_size <= 0
     or p_signed_checksum is null
     or p_signed_checksum !~ '^[0-9a-f]{64}, 'reload schema';

     or p_original_file_name_ciphertext is null
     or p_original_file_name_ciphertext !~ '^v[0-9A-Za-z_-]+:'
     or p_signer_name_ciphertext is null
     or p_signer_name_ciphertext !~ '^v[0-9A-Za-z_-]+:'
     or p_signer_ip_ciphertext is null
     or p_signer_ip_ciphertext !~ '^v[0-9A-Za-z_-]+:'
     or p_signer_agent_ciphertext is null
     or p_signer_agent_ciphertext !~ '^v[0-9A-Za-z_-]+:'
     or p_event_name_ciphertext is null
     or p_event_name_ciphertext !~ '^v[0-9A-Za-z_-]+:'
     or p_event_email_ciphertext is null
     or p_event_email_ciphertext !~ '^v[0-9A-Za-z_-]+:'
     or p_event_ip_ciphertext is null
     or p_event_ip_ciphertext !~ '^v[0-9A-Za-z_-]+:'
     or p_event_user_agent_ciphertext is null
     or p_event_user_agent_ciphertext !~ '^v[0-9A-Za-z_-]+:'
     or p_signed_at is null
     or nullif(btrim(p_consent_version), '') is null then
    raise exception 'esign_signed_evidence_is_incomplete' using errcode = '23514';
  end if;

  if p_signed_storage_path not like
    'workspaces/' || v_request.workspace_id::text || '/members/' ||
    v_request.user_id::text || '/documents/' || v_request.document_id::text || '/%' then
    raise exception 'esign_signed_storage_path_is_outside_document_workspace' using errcode = '42501';
  end if;

  select s.esign_consent_version
    into v_consent_version
    from public.workspace_document_settings s
   where s.workspace_id = v_request.workspace_id
     and s.esign_consent_text_ciphertext is not null
     and s.esign_consent_text_sha256 is not null;

  if not found or v_consent_version is distinct from p_consent_version then
    raise exception 'esign_consent_version_changed_before_signing' using errcode = '23514';
  end if;

  perform 1
    from public.documents d
   where d.id = v_request.document_id
     and d.workspace_id = v_request.workspace_id
     and d.deleted_at is null
   for update;

  if not found then
    raise exception 'esign_document_not_available' using errcode = '23503';
  end if;

  select coalesce(max(v.version_number), 0) + 1
    into v_next_version
    from public.document_versions v
   where v.workspace_id = v_request.workspace_id
     and v.document_id = v_request.document_id;

  insert into public.document_versions (
    id,
    workspace_id,
    document_id,
    version_number,
    storage_bucket,
    storage_path,
    original_file_name_ciphertext,
    mime_type,
    file_size,
    checksum_sha256,
    created_by
  ) values (
    p_signed_version_id,
    v_request.workspace_id,
    v_request.document_id,
    v_next_version,
    'documents',
    p_signed_storage_path,
    p_original_file_name_ciphertext,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    p_signed_file_size,
    p_signed_checksum,
    v_request.user_id
  )
  returning id into v_signed_version_id;

  update public.esign_requests
     set status = 'signed',
         signed_document_version_id = v_signed_version_id,
         signed_document_hash = p_signed_checksum,
         signer_name_ciphertext = p_signer_name_ciphertext,
         signer_ip_ciphertext = p_signer_ip_ciphertext,
         signer_agent_ciphertext = p_signer_agent_ciphertext,
         signed_at = p_signed_at,
         electronic_consent_at = p_signed_at,
         electronic_consent_version = p_consent_version
   where id = v_request.id;

  insert into public.esign_events (
    request_id,
    event,
    name_ciphertext,
    email_ciphertext,
    ip_ciphertext,
    user_agent_ciphertext
  ) values (
    v_request.id,
    'signed',
    p_event_name_ciphertext,
    p_event_email_ciphertext,
    p_event_ip_ciphertext,
    p_event_user_agent_ciphertext
  );

  return v_signed_version_id;
end;
$function$;

revoke all on function public.finalize_document_esign(
  uuid, uuid, text, bigint, text, text, text, text, text, text, text, text, text, timestamptz, text
) from public, anon, authenticated;
grant execute on function public.finalize_document_esign(
  uuid, uuid, text, bigint, text, text, text, text, text, text, text, text, text, timestamptz, text
) to service_role;

commit;

notify pgrst, 'reload schema';
