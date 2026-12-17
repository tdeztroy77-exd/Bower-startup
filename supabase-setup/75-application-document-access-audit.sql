-- Part 3: audited, short-lived document downloads.
-- All document storage access now flows through authenticated server routes.

drop policy if exists application_documents_object_read on storage.objects;

-- Delegated reference/document managers may read the records they are responsible for.
drop policy if exists application_references_read_private on public.application_references;
create policy application_references_read_private on public.application_references
  for select to authenticated using (
    private.has_application_permission(application_id, 'view_private_data')
    or private.has_application_permission(application_id, 'manage_references')
  );
drop policy if exists application_documents_read_private on public.application_documents;
create policy application_documents_read_private on public.application_documents
  for select to authenticated using (
    private.has_application_permission(application_id, 'view_private_data')
    or private.has_application_permission(application_id, 'manage_documents')
  );

-- Retire the older unscoped review signature from migration 74. Nested API
-- routes must prove the document belongs to the application in the URL.
revoke all on function public.review_application_document(uuid, text, text)
  from public, anon, authenticated;

create or replace function public.review_application_document(
  p_application_id uuid,
  p_document_id uuid,
  p_review_status text,
  p_reviewer_note_ciphertext text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_previous_status text;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_application_id is null or p_document_id is null
     or p_review_status is null or p_review_status not in ('accepted','rejected')
     or (p_reviewer_note_ciphertext is not null and (
       length(p_reviewer_note_ciphertext) not between 24 and 10000
       or p_reviewer_note_ciphertext !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$'
     )) then
    raise exception 'application_document_review_invalid' using errcode = '22023';
  end if;

  select d.review_status
    into v_previous_status
    from public.application_documents d
   where d.id = p_document_id
     and d.application_id = p_application_id
   for update;

  if not found then
    raise exception 'application_document_not_found' using errcode = '23503';
  end if;
  if not private.has_application_permission(p_application_id, 'manage_documents') then
    raise exception 'application_document_permission_denied' using errcode = '42501';
  end if;
  if v_previous_status <> 'pending' then
    raise exception 'application_document_already_reviewed' using errcode = '23514';
  end if;

  update public.application_documents
     set review_status = p_review_status,
         reviewed_by = v_actor,
         reviewed_at = now(),
         reviewer_note_ciphertext = p_reviewer_note_ciphertext
   where id = p_document_id
     and application_id = p_application_id;

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    p_application_id, v_actor, 'staff', 'document_' || p_review_status,
    jsonb_build_object('document_id', p_document_id, 'review_status', p_review_status)
  );

  return jsonb_build_object('document_id', p_document_id, 'review_status', p_review_status);
end;
$function$;
revoke all on function public.review_application_document(uuid, uuid, text, text)
  from public, anon;
grant execute on function public.review_application_document(uuid, uuid, text, text)
  to authenticated;


create or replace function public.record_application_document_download(
  p_application_id uuid,
  p_document_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_category text;
  v_file_size_bytes bigint;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_application_id is null or p_document_id is null then
    raise exception 'application_document_id_required' using errcode = '22023';
  end if;

  select d.category, d.file_size_bytes
    into v_category, v_file_size_bytes
    from public.application_documents d
   where d.id = p_document_id
     and d.application_id = p_application_id;

  if not found then
    raise exception 'application_document_not_found' using errcode = '23503';
  end if;
  if not (
    private.has_application_permission(p_application_id, 'view_private_data')
    or private.has_application_permission(p_application_id, 'manage_documents')
  ) then
    raise exception 'application_document_permission_denied' using errcode = '42501';
  end if;

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    p_application_id, v_actor, 'staff', 'document_downloaded',
    jsonb_build_object('document_id', p_document_id, 'category', v_category, 'file_size_bytes', v_file_size_bytes)
  );

  return jsonb_build_object('document_id', p_document_id, 'recorded', true);
end;
$function$;
revoke all on function public.record_application_document_download(uuid, uuid)
  from public, anon;
grant execute on function public.record_application_document_download(uuid, uuid)
  to authenticated;
