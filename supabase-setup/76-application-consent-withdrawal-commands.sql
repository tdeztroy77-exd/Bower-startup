-- Part 3: explicit consent withdrawal and token revocation.
-- These commands are the only authenticated path for changing consent state.

create or replace function public.withdraw_application_reference_applicant_consent(
  p_application_id uuid,
  p_reference_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_status text;
  v_withdrawn_at timestamptz;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_application_id is null or p_reference_id is null then
    raise exception 'application_reference_id_required' using errcode = '22023';
  end if;
  if not private.has_application_permission(p_application_id, 'manage_references') then
    raise exception 'application_reference_permission_denied' using errcode = '42501';
  end if;

  select r.status, r.applicant_consent_withdrawn_at
    into v_status, v_withdrawn_at
    from public.application_references r
   where r.id = p_reference_id
     and r.application_id = p_application_id
   for update;

  if not found then
    raise exception 'application_reference_not_found' using errcode = '23503';
  end if;
  if v_withdrawn_at is not null then
    return jsonb_build_object('reference_id', p_reference_id, 'already_withdrawn', true);
  end if;

  update public.application_references
     set applicant_consent_withdrawn_at = now(),
         status = case when status in ('not_requested','requested') then 'withdrawn' else status end,
         updated_at = now()
   where id = p_reference_id
     and application_id = p_application_id;

  update public.application_reference_tokens
     set revoked_at = coalesce(revoked_at, now())
   where reference_id = p_reference_id
     and used_at is null;

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    p_application_id, v_actor, 'staff', 'reference_applicant_consent_withdrawn',
    jsonb_build_object('reference_id', p_reference_id, 'previous_status', v_status)
  );

  return jsonb_build_object('reference_id', p_reference_id, 'withdrawn', true);
end;
$function$;
revoke all on function public.withdraw_application_reference_applicant_consent(uuid, uuid) from public, anon;
grant execute on function public.withdraw_application_reference_applicant_consent(uuid, uuid) to authenticated;


create or replace function public.withdraw_application_reference_referee_consent(
  p_application_id uuid,
  p_reference_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_consent_status text;
  v_withdrawn_at timestamptz;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_application_id is null or p_reference_id is null then
    raise exception 'application_reference_id_required' using errcode = '22023';
  end if;
  if not private.has_application_permission(p_application_id, 'manage_references') then
    raise exception 'application_reference_permission_denied' using errcode = '42501';
  end if;

  select r.referee_consent_status, r.referee_consent_withdrawn_at
    into v_consent_status, v_withdrawn_at
    from public.application_references r
   where r.id = p_reference_id
     and r.application_id = p_application_id
   for update;

  if not found then
    raise exception 'application_reference_not_found' using errcode = '23503';
  end if;
  if v_withdrawn_at is not null or v_consent_status = 'withdrawn' then
    return jsonb_build_object('reference_id', p_reference_id, 'already_withdrawn', true);
  end if;
  if v_consent_status <> 'granted' then
    raise exception 'referee_consent_not_granted' using errcode = '23514';
  end if;

  update public.application_references
     set referee_consent_status = 'withdrawn',
         referee_consent_withdrawn_at = now(),
         updated_at = now()
   where id = p_reference_id
     and application_id = p_application_id;

  update public.application_reference_tokens
     set revoked_at = coalesce(revoked_at, now())
   where reference_id = p_reference_id
     and used_at is null;

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    p_application_id, v_actor, 'staff', 'reference_referee_consent_withdrawn',
    jsonb_build_object('reference_id', p_reference_id)
  );

  return jsonb_build_object('reference_id', p_reference_id, 'withdrawn', true);
end;
$function$;
revoke all on function public.withdraw_application_reference_referee_consent(uuid, uuid) from public, anon;
grant execute on function public.withdraw_application_reference_referee_consent(uuid, uuid) to authenticated;


create or replace function public.withdraw_application_screening_consent(
  p_application_id uuid,
  p_screening_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_status text;
  v_withdrawn_at timestamptz;
  v_next_status text;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_application_id is null or p_screening_id is null then
    raise exception 'application_screening_id_required' using errcode = '22023';
  end if;
  if not private.has_application_permission(p_application_id, 'review_screening') then
    raise exception 'application_screening_permission_denied' using errcode = '42501';
  end if;

  select s.status, s.consent_withdrawn_at
    into v_status, v_withdrawn_at
    from public.application_screenings s
   where s.id = p_screening_id
     and s.application_id = p_application_id
   for update;

  if not found then
    raise exception 'application_screening_not_found' using errcode = '23503';
  end if;
  if v_withdrawn_at is not null then
    return jsonb_build_object('screening_id', p_screening_id, 'already_withdrawn', true);
  end if;

  v_next_status := case
    when v_status in ('pending','in_progress') then 'cancelled'
    else v_status
  end;

  update public.application_screenings
     set consent_withdrawn_at = now(),
         status = v_next_status,
         updated_at = now()
   where id = p_screening_id
     and application_id = p_application_id;

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    p_application_id, v_actor, 'staff', 'screening_consent_withdrawn',
    jsonb_build_object('screening_id', p_screening_id, 'previous_status', v_status, 'status', v_next_status)
  );

  return jsonb_build_object('screening_id', p_screening_id, 'status', v_next_status, 'withdrawn', true);
end;
$function$;
revoke all on function public.withdraw_application_screening_consent(uuid, uuid) from public, anon;
grant execute on function public.withdraw_application_screening_consent(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
