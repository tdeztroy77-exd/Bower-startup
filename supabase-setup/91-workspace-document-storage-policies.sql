-- 91-workspace-document-storage-policies.sql
-- New document objects use:
--   workspace_id/document_id/version_id/blob
-- Legacy user-scoped property-photo objects remain readable/writable under
-- their existing policies until a separate, verified migration is approved.

begin;

update storage.buckets
set allowed_mime_types = null,
    file_size_limit = null
where id = 'documents';

drop policy if exists documents_workspace_object_select on storage.objects;
create policy documents_workspace_object_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'documents'
    and exists (
      select 1
      from public.document_versions v
      join public.documents d on d.id = v.document_id
      where v.storage_bucket = 'documents'
        and v.storage_path = storage.objects.name
        and v.storage_status = 'stored'
        and (
          private.is_workspace_member(v.workspace_id)
          or (
            d.property_id is not null
            and d.tenant_id is null
            and d.management_arrangement_id is null
            and private.can_view_legal_owner_property(d.property_id)
          )
        )
    )
  );

drop policy if exists documents_workspace_object_insert on storage.objects;
create policy documents_workspace_object_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'documents'
    and exists (
      select 1
      from public.document_versions v
      join public.documents d on d.id = v.document_id
      left join public.workspace_document_settings s on s.workspace_id = v.workspace_id
      where v.storage_bucket = 'documents'
        and v.storage_path = storage.objects.name
        and v.storage_status in ('pending', 'failed')
        and v.created_by = private.current_bower_user_id()
        and d.workspace_id = v.workspace_id
        and private.is_workspace_member(v.workspace_id)
        and (
          s.max_file_size_bytes is null
          or (
            storage.objects.metadata ->> 'size' ~ '^[0-9]+$'
            and (storage.objects.metadata ->> 'size')::bigint <= s.max_file_size_bytes
          )
        )
        and (
          coalesce(cardinality(s.allowed_mime_types), 0) = 0
          or storage.objects.metadata ->> 'mimetype' = any(s.allowed_mime_types)
        )
    )
  );

comment on policy documents_workspace_object_select on storage.objects is
  'Read only stored document versions belonging to a workspace member or a linked legal owner with property-level document visibility.';
comment on policy documents_workspace_object_insert on storage.objects is
  'Upload only to a pre-registered pending document version in the caller workspace, subject to workspace file settings.';

commit;
