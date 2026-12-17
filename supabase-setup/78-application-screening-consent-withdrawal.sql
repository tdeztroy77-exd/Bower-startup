-- Part 3: explicit screening consent withdrawal.
-- Pending work is cancelled atomically; completed outcomes remain historical
-- records but are no longer surfaced by normal screening reads.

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
