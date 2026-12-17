-- Part 3: authenticated reference, screening and document commands.
-- Depends on migrations 72 and 73. No client receives service-role table writes.

create or replace function public.create_application_reference_request(
  p_application_id uuid,
  p_applicant_id uuid,
  p_relationship text,
  p_contact_payload_ciphertext text,
  p_applicant_consent_version text,
  p_applicant_consented_at timestamptz,
  p_response_token_hash text,
  p_token_expires_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_application_status text;
  v_reference_id uuid;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_application_id is null or p_applicant_id is null
     or p_relationship is null or length(btrim(p_relationship)) not between 1 and 80
     or p_contact_payload_ciphertext is null
     or length(p_contact_payload_ciphertext) not between 24 and 30000
     or p_contact_payload_ciphertext !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$'
     or p_applicant_consent_version is null
     or p_applicant_consent_version !~ '^[A-Za-z0-9._-]{1,80} is null
     or p_response_token_hash !~ '^[a-f0-9]{64}$'
     or p_token_expires_at is null
     or p_token_expires_at <= now() + interval '5 minutes'
     or p_token_expires_at > now() + interval '14 days' then
    raise exception 'application_reference_input_invalid' using errcode = '22023';
  end if;

  if not private.has_application_permission(p_application_id, 'manage_references') then
    raise exception 'application_reference_permission_denied' using errcode = '42501';
  end if;

  select a.status
    into v_application_status
    from public.rental_applications a
   where a.id = p_application_id
   for update;

  if not found then
    raise exception 'application_not_found' using errcode = '23503';
  end if;
  if v_application_status not in ('submitted','in_review','information_required','screening') then
    raise exception 'application_reference_requires_active_review' using errcode = '23514';
  end if;

  if not exists (
    select 1
      from public.application_applicants aa
     where aa.id = p_applicant_id
       and aa.application_id = p_application_id
  ) then
    raise exception 'application_reference_applicant_mismatch' using errcode = '23503';
  end if;

  insert into public.application_references (
    application_id, applicant_id, relationship, contact_payload_ciphertext,
    applicant_consent_version, applicant_consented_at,
    referee_consent_status, status, requested_by, requested_at
  )
  values (
    p_application_id, p_applicant_id, btrim(p_relationship), p_contact_payload_ciphertext,
    p_applicant_consent_version, p_applicant_consented_at,
    'pending', 'requested', v_actor, now()
  )
  returning id into v_reference_id;

  insert into public.application_reference_tokens (
    reference_id, token_hash, expires_at, created_by
  )
  values (
    v_reference_id, p_response_token_hash, p_token_expires_at, v_actor
  );

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    p_application_id, v_actor, 'staff', 'reference_requested',
    jsonb_build_object('reference_id', v_reference_id, 'applicant_id', p_applicant_id)
  );

  return jsonb_build_object(
    'reference_id', v_reference_id,
    'token_expires_at', p_token_expires_at
  );
end;
$function$;
revoke all on function public.create_application_reference_request(uuid, uuid, text, text, text, timestamptz, text, timestamptz) from public, anon;
grant execute on function public.create_application_reference_request(uuid, uuid, text, text, text, timestamptz, text, timestamptz) to authenticated;


create or replace function public.submit_application_reference_response(
  p_token_hash text,
  p_consent_granted boolean,
  p_consent_version text,
  p_response_payload_ciphertext text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_token public.application_reference_tokens%rowtype;
  v_reference public.application_references%rowtype;
  v_new_status text;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_consent_granted is null
     or p_consent_version is null
     or p_consent_version !~ '^[A-Za-z0-9._-]{1,80}$' then
    raise exception 'reference_response_input_invalid' using errcode = '22023';
  end if;
  if p_consent_granted and (
       p_response_payload_ciphertext is null
       or length(p_response_payload_ciphertext) not between 24 and 30000
       or p_response_payload_ciphertext !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$'
     ) then
    raise exception 'reference_response_payload_invalid' using errcode = '22023';
  end if;
  if not p_consent_granted and p_response_payload_ciphertext is not null then
    raise exception 'declined_reference_must_not_include_response' using errcode = '22023';
  end if;

  select *
    into v_token
    from public.application_reference_tokens t
   where t.token_hash = p_token_hash
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'invalid_or_expired');
  end if;

  if v_token.revoked_at is not null
     or v_token.used_at is not null
     or v_token.expires_at <= now()
     or v_token.attempt_count >= 5 then
    update public.application_reference_tokens
       set attempt_count = least(attempt_count + 1, 5),
           last_attempt_at = now(),
           revoked_at = case
             when expires_at <= now() or attempt_count >= 4 then coalesce(revoked_at, now())
             else revoked_at
           end
     where id = v_token.id;
    return jsonb_build_object('ok', false, 'code', 'invalid_or_expired');
  end if;

  select *
    into v_reference
    from public.application_references r
   where r.id = v_token.reference_id
   for update;

  if not found
     or v_reference.status <> 'requested'
     or v_reference.applicant_consent_withdrawn_at is not null then
    update public.application_reference_tokens
       set revoked_at = coalesce(revoked_at, now()),
           attempt_count = least(attempt_count + 1, 5),
           last_attempt_at = now()
     where id = v_token.id;
    return jsonb_build_object('ok', false, 'code', 'invalid_or_expired');
  end if;

  v_new_status := case when p_consent_granted then 'received' else 'declined' end;

  update public.application_reference_tokens
     set used_at = now(),
         attempt_count = least(attempt_count + 1, 5),
         last_attempt_at = now()
   where id = v_token.id;

  update public.application_references
     set referee_consent_status = case when p_consent_granted then 'granted' else 'declined' end,
         referee_consent_version = p_consent_version,
         referee_consented_at = now(),
         status = v_new_status,
         response_payload_ciphertext = p_response_payload_ciphertext,
         responded_at = now(),
         updated_at = now()
   where id = v_reference.id;

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    v_reference.application_id, null, 'system',
    case when p_consent_granted then 'reference_received' else 'reference_declined' end,
    jsonb_build_object('reference_id', v_reference.id, 'status', v_new_status)
  );

  return jsonb_build_object('ok', true, 'status', v_new_status);
end;
$function$;
revoke all on function public.submit_application_reference_response(text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.submit_application_reference_response(text, boolean, text, text) to service_role;


create or replace function public.create_application_screening(
  p_application_id uuid,
  p_applicant_id uuid,
  p_screening_type text,
  p_method text,
  p_consent_version text,
  p_consent_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_application_status text;
  v_screening_id uuid;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_application_id is null or p_applicant_id is null
     or p_screening_type is null or length(btrim(p_screening_type)) not between 1 and 80
     or p_method is null or p_method not in ('manual','provider','document_review')
     or p_consent_version is null or p_consent_version !~ '^[A-Za-z0-9._-]{1,80}$'
     or (p_consent_reference is not null and length(p_consent_reference) > 200) then
    raise exception 'application_screening_input_invalid' using errcode = '22023';
  end if;
  if not private.has_application_permission(p_application_id, 'review_screening') then
    raise exception 'application_screening_permission_denied' using errcode = '42501';
  end if;

  select a.status into v_application_status
    from public.rental_applications a
   where a.id = p_application_id
   for update;
  if not found then
    raise exception 'application_not_found' using errcode = '23503';
  end if;
  if v_application_status not in ('submitted','in_review','information_required','screening') then
    raise exception 'application_screening_requires_active_review' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.application_applicants aa
     where aa.id = p_applicant_id and aa.application_id = p_application_id
  ) then
    raise exception 'application_screening_applicant_mismatch' using errcode = '23503';
  end if;

  insert into public.application_screenings (
    application_id, applicant_id, screening_type, method, status,
    consent_version, consented_at, consent_reference, requested_by, requested_at
  )
  values (
    p_application_id, p_applicant_id, btrim(p_screening_type), p_method, 'pending',
    p_consent_version, now(), nullif(btrim(coalesce(p_consent_reference,'')), ''),
    v_actor, now()
  )
  returning id into v_screening_id;

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    p_application_id, v_actor, 'staff', 'screening_requested',
    jsonb_build_object('screening_id', v_screening_id, 'applicant_id', p_applicant_id, 'screening_type', p_screening_type)
  );

  return jsonb_build_object('screening_id', v_screening_id, 'status', 'pending');
end;
$function$;
revoke all on function public.create_application_screening(uuid, uuid, text, text, text, text) from public, anon;
grant execute on function public.create_application_screening(uuid, uuid, text, text, text, text) to authenticated;


create or replace function public.complete_application_screening(
  p_screening_id uuid,
  p_status text,
  p_result_classification text,
  p_result_payload_ciphertext text default null,
  p_reviewer_note_ciphertext text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_application_id uuid;
  v_previous_status text;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('completed','unable_to_complete','cancelled')
     or (p_status = 'completed' and (p_result_classification is null or p_result_classification not in ('clear','review','not_clear','inconclusive')))
     or (p_result_classification is not null and p_result_classification not in ('clear','review','not_clear','inconclusive'))
     or (p_status <> 'completed' and (p_result_classification is not null or p_result_payload_ciphertext is not null))
     or (p_result_payload_ciphertext is not null and (
       length(p_result_payload_ciphertext) not between 24 and 30000
       or p_result_payload_ciphertext !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$'
     ))
     or (p_reviewer_note_ciphertext is not null and (
       length(p_reviewer_note_ciphertext) not between 24 and 10000
       or p_reviewer_note_ciphertext !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$'
     )) then
    raise exception 'application_screening_result_invalid' using errcode = '22023';
  end if;

  select s.application_id, s.status
    into v_application_id, v_previous_status
    from public.application_screenings s
   where s.id = p_screening_id
   for update;
  if not found then
    raise exception 'application_screening_not_found' using errcode = '23503';
  end if;
  if not private.has_application_permission(v_application_id, 'review_screening') then
    raise exception 'application_screening_permission_denied' using errcode = '42501';
  end if;
  if v_previous_status in ('completed','cancelled','unable_to_complete') then
    raise exception 'application_screening_is_final' using errcode = '23514';
  end if;

  update public.application_screenings
     set status = p_status,
         result_classification = p_result_classification,
         result_payload_ciphertext = p_result_payload_ciphertext,
         reviewer_note_ciphertext = p_reviewer_note_ciphertext,
         completed_by = v_actor,
         completed_at = now(),
         updated_at = now()
   where id = p_screening_id;

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    v_application_id, v_actor, 'staff', 'screening_' || p_status,
    jsonb_build_object('screening_id', p_screening_id, 'status', p_status, 'classification', p_result_classification)
  );

  return jsonb_build_object('screening_id', p_screening_id, 'status', p_status);
end;
$function$;
revoke all on function public.complete_application_screening(uuid, text, text, text, text) from public, anon;
grant execute on function public.complete_application_screening(uuid, text, text, text, text) to authenticated;


create or replace function public.create_application_document_record(
  p_document_id uuid,
  p_application_id uuid,
  p_applicant_id uuid,
  p_category text,
  p_storage_object_path text,
  p_original_filename_ciphertext text,
  p_mime_type text,
  p_sha256_digest text,
  p_file_size_bytes bigint
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_application_status text;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_document_id is null or p_application_id is null or p_category is null or p_category not in (
       'identity','proof_of_address','proof_of_income','employment',
       'rental_history','company_registration','other'
     )
     or p_storage_object_path is null or p_storage_object_path <> p_application_id::text || '/' || p_document_id::text
     or p_original_filename_ciphertext is null
     or length(p_original_filename_ciphertext) not between 24 and 2000
     or p_original_filename_ciphertext !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$'
     or p_mime_type is null or p_mime_type not in ('application/pdf','image/jpeg','image/png','image/webp')
     or p_sha256_digest is null or p_sha256_digest !~ '^[a-f0-9]{64}$'
     or p_file_size_bytes is null or p_file_size_bytes not between 1 and 10485760 then
    raise exception 'application_document_input_invalid' using errcode = '22023';
  end if;
  if not private.has_application_permission(p_application_id, 'manage_documents') then
    raise exception 'application_document_permission_denied' using errcode = '42501';
  end if;

  select a.status into v_application_status
    from public.rental_applications a
   where a.id = p_application_id
   for update;
  if not found then
    raise exception 'application_not_found' using errcode = '23503';
  end if;
  if v_application_status not in ('submitted','in_review','information_required','screening','offer_pending') then
    raise exception 'application_document_requires_active_review' using errcode = '23514';
  end if;
  if p_applicant_id is not null and not exists (
    select 1 from public.application_applicants aa
     where aa.id = p_applicant_id and aa.application_id = p_application_id
  ) then
    raise exception 'application_document_applicant_mismatch' using errcode = '23503';
  end if;
  if not exists (
    select 1
      from storage.objects o
     where o.bucket_id = 'application-documents'
       and o.name = p_storage_object_path
  ) then
    raise exception 'application_document_object_missing' using errcode = '23503';
  end if;

  insert into public.application_documents (
    id, application_id, applicant_id, storage_object_path, category,
    original_filename_ciphertext, mime_type, sha256_digest, file_size_bytes,
    uploaded_by, uploaded_at
  )
  values (
    p_document_id, p_application_id, p_applicant_id, p_storage_object_path, p_category,
    p_original_filename_ciphertext, p_mime_type, p_sha256_digest, p_file_size_bytes,
    v_actor, now()
  );

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    p_application_id, v_actor, 'staff', 'document_uploaded',
    jsonb_build_object('document_id', p_document_id, 'applicant_id', p_applicant_id, 'category', p_category, 'mime_type', p_mime_type, 'file_size_bytes', p_file_size_bytes)
  );

  return jsonb_build_object('document_id', p_document_id, 'review_status', 'pending');
end;
$function$;
revoke all on function public.create_application_document_record(uuid, uuid, uuid, text, text, text, text, text, bigint) from public, anon;
grant execute on function public.create_application_document_record(uuid, uuid, uuid, text, text, text, text, text, bigint) to authenticated;


create or replace function public.review_application_document(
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
  v_application_id uuid;
  v_previous_status text;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_review_status is null or p_review_status not in ('accepted','rejected')
     or (p_reviewer_note_ciphertext is not null and (
       length(p_reviewer_note_ciphertext) not between 24 and 10000
       or p_reviewer_note_ciphertext !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$'
     )) then
    raise exception 'application_document_review_invalid' using errcode = '22023';
  end if;

  select d.application_id, d.review_status
    into v_application_id, v_previous_status
    from public.application_documents d
   where d.id = p_document_id
   for update;
  if not found then
    raise exception 'application_document_not_found' using errcode = '23503';
  end if;
  if not private.has_application_permission(v_application_id, 'manage_documents') then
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
   where id = p_document_id;

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    v_application_id, v_actor, 'staff', 'document_' || p_review_status,
    jsonb_build_object('document_id', p_document_id, 'review_status', p_review_status)
  );

  return jsonb_build_object('document_id', p_document_id, 'review_status', p_review_status);
end;
$function$;
revoke all on function public.review_application_document(uuid, text, text) from public, anon;
grant execute on function public.review_application_document(uuid, text, text) to authenticated;


notify pgrst, 'reload schema';

     or p_applicant_consented_at is null
     or p_applicant_consented_at > now()
     or p_applicant_consented_at < now() - interval '365 days'
     or p_response_token_hash is null
     or p_response_token_hash !~ '^[a-f0-9]{64}$'
     or p_token_expires_at is null
     or p_token_expires_at <= now() + interval '5 minutes'
     or p_token_expires_at > now() + interval '14 days' then
    raise exception 'application_reference_input_invalid' using errcode = '22023';
  end if;

  if not private.has_application_permission(p_application_id, 'manage_references') then
    raise exception 'application_reference_permission_denied' using errcode = '42501';
  end if;

  select a.status
    into v_application_status
    from public.rental_applications a
   where a.id = p_application_id
   for update;

  if not found then
    raise exception 'application_not_found' using errcode = '23503';
  end if;
  if v_application_status not in ('submitted','in_review','information_required','screening') then
    raise exception 'application_reference_requires_active_review' using errcode = '23514';
  end if;

  if not exists (
    select 1
      from public.application_applicants aa
     where aa.id = p_applicant_id
       and aa.application_id = p_application_id
  ) then
    raise exception 'application_reference_applicant_mismatch' using errcode = '23503';
  end if;

  insert into public.application_references (
    application_id, applicant_id, relationship, contact_payload_ciphertext,
    applicant_consent_version, applicant_consented_at,
    referee_consent_status, status, requested_by, requested_at
  )
  values (
    p_application_id, p_applicant_id, btrim(p_relationship), p_contact_payload_ciphertext,
    p_applicant_consent_version, now(),
    'pending', 'requested', v_actor, now()
  )
  returning id into v_reference_id;

  insert into public.application_reference_tokens (
    reference_id, token_hash, expires_at, created_by
  )
  values (
    v_reference_id, p_response_token_hash, p_token_expires_at, v_actor
  );

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    p_application_id, v_actor, 'staff', 'reference_requested',
    jsonb_build_object('reference_id', v_reference_id, 'applicant_id', p_applicant_id)
  );

  return jsonb_build_object(
    'reference_id', v_reference_id,
    'token_expires_at', p_token_expires_at
  );
end;
$function$;
revoke all on function public.create_application_reference_request(uuid, uuid, text, text, text, timestamptz, text, timestamptz) from public, anon;
grant execute on function public.create_application_reference_request(uuid, uuid, text, text, text, timestamptz, text, timestamptz) to authenticated;


create or replace function public.submit_application_reference_response(
  p_token_hash text,
  p_consent_granted boolean,
  p_consent_version text,
  p_response_payload_ciphertext text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_token public.application_reference_tokens%rowtype;
  v_reference public.application_references%rowtype;
  v_new_status text;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_consent_granted is null
     or p_consent_version is null
     or p_consent_version !~ '^[A-Za-z0-9._-]{1,80}$' then
    raise exception 'reference_response_input_invalid' using errcode = '22023';
  end if;
  if p_consent_granted and (
       p_response_payload_ciphertext is null
       or length(p_response_payload_ciphertext) not between 24 and 30000
       or p_response_payload_ciphertext !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$'
     ) then
    raise exception 'reference_response_payload_invalid' using errcode = '22023';
  end if;
  if not p_consent_granted and p_response_payload_ciphertext is not null then
    raise exception 'declined_reference_must_not_include_response' using errcode = '22023';
  end if;

  select *
    into v_token
    from public.application_reference_tokens t
   where t.token_hash = p_token_hash
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'invalid_or_expired');
  end if;

  if v_token.revoked_at is not null
     or v_token.used_at is not null
     or v_token.expires_at <= now()
     or v_token.attempt_count >= 5 then
    update public.application_reference_tokens
       set attempt_count = least(attempt_count + 1, 5),
           last_attempt_at = now(),
           revoked_at = case
             when expires_at <= now() or attempt_count >= 4 then coalesce(revoked_at, now())
             else revoked_at
           end
     where id = v_token.id;
    return jsonb_build_object('ok', false, 'code', 'invalid_or_expired');
  end if;

  select *
    into v_reference
    from public.application_references r
   where r.id = v_token.reference_id
   for update;

  if not found
     or v_reference.status <> 'requested'
     or v_reference.applicant_consent_withdrawn_at is not null then
    update public.application_reference_tokens
       set revoked_at = coalesce(revoked_at, now()),
           attempt_count = least(attempt_count + 1, 5),
           last_attempt_at = now()
     where id = v_token.id;
    return jsonb_build_object('ok', false, 'code', 'invalid_or_expired');
  end if;

  v_new_status := case when p_consent_granted then 'received' else 'declined' end;

  update public.application_reference_tokens
     set used_at = now(),
         attempt_count = least(attempt_count + 1, 5),
         last_attempt_at = now()
   where id = v_token.id;

  update public.application_references
     set referee_consent_status = case when p_consent_granted then 'granted' else 'declined' end,
         referee_consent_version = p_consent_version,
         referee_consented_at = now(),
         status = v_new_status,
         response_payload_ciphertext = p_response_payload_ciphertext,
         responded_at = now(),
         updated_at = now()
   where id = v_reference.id;

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    v_reference.application_id, null, 'system',
    case when p_consent_granted then 'reference_received' else 'reference_declined' end,
    jsonb_build_object('reference_id', v_reference.id, 'status', v_new_status)
  );

  return jsonb_build_object('ok', true, 'status', v_new_status);
end;
$function$;
revoke all on function public.submit_application_reference_response(text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.submit_application_reference_response(text, boolean, text, text) to service_role;


create or replace function public.create_application_screening(
  p_application_id uuid,
  p_applicant_id uuid,
  p_screening_type text,
  p_method text,
  p_consent_version text,
  p_consent_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_application_status text;
  v_screening_id uuid;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_application_id is null or p_applicant_id is null
     or p_screening_type is null or length(btrim(p_screening_type)) not between 1 and 80
     or p_method is null or p_method not in ('manual','provider','document_review')
     or p_consent_version is null or p_consent_version !~ '^[A-Za-z0-9._-]{1,80}$'
     or (p_consent_reference is not null and length(p_consent_reference) > 200) then
    raise exception 'application_screening_input_invalid' using errcode = '22023';
  end if;
  if not private.has_application_permission(p_application_id, 'review_screening') then
    raise exception 'application_screening_permission_denied' using errcode = '42501';
  end if;

  select a.status into v_application_status
    from public.rental_applications a
   where a.id = p_application_id
   for update;
  if not found then
    raise exception 'application_not_found' using errcode = '23503';
  end if;
  if v_application_status not in ('submitted','in_review','information_required','screening') then
    raise exception 'application_screening_requires_active_review' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.application_applicants aa
     where aa.id = p_applicant_id and aa.application_id = p_application_id
  ) then
    raise exception 'application_screening_applicant_mismatch' using errcode = '23503';
  end if;

  insert into public.application_screenings (
    application_id, applicant_id, screening_type, method, status,
    consent_version, consented_at, consent_reference, requested_by, requested_at
  )
  values (
    p_application_id, p_applicant_id, btrim(p_screening_type), p_method, 'pending',
    p_consent_version, now(), nullif(btrim(coalesce(p_consent_reference,'')), ''),
    v_actor, now()
  )
  returning id into v_screening_id;

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    p_application_id, v_actor, 'staff', 'screening_requested',
    jsonb_build_object('screening_id', v_screening_id, 'applicant_id', p_applicant_id, 'screening_type', p_screening_type)
  );

  return jsonb_build_object('screening_id', v_screening_id, 'status', 'pending');
end;
$function$;
revoke all on function public.create_application_screening(uuid, uuid, text, text, text, text) from public, anon;
grant execute on function public.create_application_screening(uuid, uuid, text, text, text, text) to authenticated;


create or replace function public.complete_application_screening(
  p_screening_id uuid,
  p_status text,
  p_result_classification text,
  p_result_payload_ciphertext text default null,
  p_reviewer_note_ciphertext text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_application_id uuid;
  v_previous_status text;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('completed','unable_to_complete','cancelled')
     or (p_status = 'completed' and (p_result_classification is null or p_result_classification not in ('clear','review','not_clear','inconclusive')))
     or (p_result_classification is not null and p_result_classification not in ('clear','review','not_clear','inconclusive'))
     or (p_status <> 'completed' and (p_result_classification is not null or p_result_payload_ciphertext is not null))
     or (p_result_payload_ciphertext is not null and (
       length(p_result_payload_ciphertext) not between 24 and 30000
       or p_result_payload_ciphertext !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$'
     ))
     or (p_reviewer_note_ciphertext is not null and (
       length(p_reviewer_note_ciphertext) not between 24 and 10000
       or p_reviewer_note_ciphertext !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$'
     )) then
    raise exception 'application_screening_result_invalid' using errcode = '22023';
  end if;

  select s.application_id, s.status
    into v_application_id, v_previous_status
    from public.application_screenings s
   where s.id = p_screening_id
   for update;
  if not found then
    raise exception 'application_screening_not_found' using errcode = '23503';
  end if;
  if not private.has_application_permission(v_application_id, 'review_screening') then
    raise exception 'application_screening_permission_denied' using errcode = '42501';
  end if;
  if v_previous_status in ('completed','cancelled','unable_to_complete') then
    raise exception 'application_screening_is_final' using errcode = '23514';
  end if;

  update public.application_screenings
     set status = p_status,
         result_classification = p_result_classification,
         result_payload_ciphertext = p_result_payload_ciphertext,
         reviewer_note_ciphertext = p_reviewer_note_ciphertext,
         completed_by = v_actor,
         completed_at = now(),
         updated_at = now()
   where id = p_screening_id;

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    v_application_id, v_actor, 'staff', 'screening_' || p_status,
    jsonb_build_object('screening_id', p_screening_id, 'status', p_status, 'classification', p_result_classification)
  );

  return jsonb_build_object('screening_id', p_screening_id, 'status', p_status);
end;
$function$;
revoke all on function public.complete_application_screening(uuid, text, text, text, text) from public, anon;
grant execute on function public.complete_application_screening(uuid, text, text, text, text) to authenticated;


create or replace function public.create_application_document_record(
  p_document_id uuid,
  p_application_id uuid,
  p_applicant_id uuid,
  p_category text,
  p_storage_object_path text,
  p_original_filename_ciphertext text,
  p_mime_type text,
  p_sha256_digest text,
  p_file_size_bytes bigint
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_application_status text;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_document_id is null or p_application_id is null or p_category is null or p_category not in (
       'identity','proof_of_address','proof_of_income','employment',
       'rental_history','company_registration','other'
     )
     or p_storage_object_path is null or p_storage_object_path <> p_application_id::text || '/' || p_document_id::text
     or p_original_filename_ciphertext is null
     or length(p_original_filename_ciphertext) not between 24 and 2000
     or p_original_filename_ciphertext !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$'
     or p_mime_type is null or p_mime_type not in ('application/pdf','image/jpeg','image/png','image/webp')
     or p_sha256_digest is null or p_sha256_digest !~ '^[a-f0-9]{64}$'
     or p_file_size_bytes is null or p_file_size_bytes not between 1 and 10485760 then
    raise exception 'application_document_input_invalid' using errcode = '22023';
  end if;
  if not private.has_application_permission(p_application_id, 'manage_documents') then
    raise exception 'application_document_permission_denied' using errcode = '42501';
  end if;

  select a.status into v_application_status
    from public.rental_applications a
   where a.id = p_application_id
   for update;
  if not found then
    raise exception 'application_not_found' using errcode = '23503';
  end if;
  if v_application_status not in ('submitted','in_review','information_required','screening','offer_pending') then
    raise exception 'application_document_requires_active_review' using errcode = '23514';
  end if;
  if p_applicant_id is not null and not exists (
    select 1 from public.application_applicants aa
     where aa.id = p_applicant_id and aa.application_id = p_application_id
  ) then
    raise exception 'application_document_applicant_mismatch' using errcode = '23503';
  end if;
  if not exists (
    select 1
      from storage.objects o
     where o.bucket_id = 'application-documents'
       and o.name = p_storage_object_path
  ) then
    raise exception 'application_document_object_missing' using errcode = '23503';
  end if;

  insert into public.application_documents (
    id, application_id, applicant_id, storage_object_path, category,
    original_filename_ciphertext, mime_type, sha256_digest, file_size_bytes,
    uploaded_by, uploaded_at
  )
  values (
    p_document_id, p_application_id, p_applicant_id, p_storage_object_path, p_category,
    p_original_filename_ciphertext, p_mime_type, p_sha256_digest, p_file_size_bytes,
    v_actor, now()
  );

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    p_application_id, v_actor, 'staff', 'document_uploaded',
    jsonb_build_object('document_id', p_document_id, 'applicant_id', p_applicant_id, 'category', p_category, 'mime_type', p_mime_type, 'file_size_bytes', p_file_size_bytes)
  );

  return jsonb_build_object('document_id', p_document_id, 'review_status', 'pending');
end;
$function$;
revoke all on function public.create_application_document_record(uuid, uuid, uuid, text, text, text, text, text, bigint) from public, anon;
grant execute on function public.create_application_document_record(uuid, uuid, uuid, text, text, text, text, text, bigint) to authenticated;


create or replace function public.review_application_document(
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
  v_application_id uuid;
  v_previous_status text;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_review_status is null or p_review_status not in ('accepted','rejected')
     or (p_reviewer_note_ciphertext is not null and (
       length(p_reviewer_note_ciphertext) not between 24 and 10000
       or p_reviewer_note_ciphertext !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$'
     )) then
    raise exception 'application_document_review_invalid' using errcode = '22023';
  end if;

  select d.application_id, d.review_status
    into v_application_id, v_previous_status
    from public.application_documents d
   where d.id = p_document_id
   for update;
  if not found then
    raise exception 'application_document_not_found' using errcode = '23503';
  end if;
  if not private.has_application_permission(v_application_id, 'manage_documents') then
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
   where id = p_document_id;

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    v_application_id, v_actor, 'staff', 'document_' || p_review_status,
    jsonb_build_object('document_id', p_document_id, 'review_status', p_review_status)
  );

  return jsonb_build_object('document_id', p_document_id, 'review_status', p_review_status);
end;
$function$;
revoke all on function public.review_application_document(uuid, text, text) from public, anon;
grant execute on function public.review_application_document(uuid, text, text) to authenticated;


notify pgrst, 'reload schema';
