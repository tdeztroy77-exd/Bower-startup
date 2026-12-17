-- Part 3: permit encrypted reference payload erasure after consent withdrawal.

alter table public.application_references
  alter column contact_payload_ciphertext drop not null;

-- Redact any rows already marked withdrawn before enforcing the new checks.
update public.application_references
   set contact_payload_ciphertext = null,
       response_payload_ciphertext = null
 where applicant_consent_withdrawn_at is not null;

update public.application_references
   set response_payload_ciphertext = null
 where referee_consent_status = 'withdrawn';

alter table public.application_references
  drop constraint if exists application_references_received_metadata_check;
alter table public.application_references
  add constraint application_references_received_metadata_check
  check (
    status <> 'received'
    or (
      referee_consent_status in ('granted','withdrawn')
      and responded_at is not null
      and (
        applicant_consent_withdrawn_at is not null
        or referee_consent_status = 'withdrawn'
        or response_payload_ciphertext is not null
      )
    )
  );

alter table public.application_references
  drop constraint if exists application_references_applicant_withdrawal_payload_check;
alter table public.application_references
  add constraint application_references_applicant_withdrawal_payload_check
  check (
    applicant_consent_withdrawn_at is null
    or contact_payload_ciphertext is null
  );

alter table public.application_references
  drop constraint if exists application_references_referee_withdrawal_payload_check;
alter table public.application_references
  add constraint application_references_referee_withdrawal_payload_check
  check (
    referee_consent_status <> 'withdrawn'
    or response_payload_ciphertext is null
  );

comment on column public.application_references.contact_payload_ciphertext is
  'Encrypted reference contact details; set to null when applicant consent is withdrawn.';
comment on column public.application_references.response_payload_ciphertext is
  'Encrypted referee response; set to null when applicant or referee consent is withdrawn.';

-- Replace the withdrawal command now that encrypted payload columns are nullable.
create or replace function public.withdraw_application_reference_consent(
  p_application_id uuid,
  p_reference_id uuid,
  p_scope text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := private.current_bower_user_id();
  v_reference public.application_references%rowtype;
  v_event_type text;
begin
  if v_actor is null then
    raise exception 'bower_actor_required' using errcode = '42501';
  end if;
  if p_application_id is null or p_reference_id is null
     or p_scope is null or p_scope not in ('applicant','referee') then
    raise exception 'reference_withdrawal_input_invalid' using errcode = '22023';
  end if;
  if not private.has_application_permission(p_application_id, 'manage_references') then
    raise exception 'application_reference_permission_denied' using errcode = '42501';
  end if;

  select r.*
    into v_reference
    from public.application_references r
   where r.id = p_reference_id
     and r.application_id = p_application_id
   for update;

  if not found then
    raise exception 'application_reference_not_found' using errcode = '23503';
  end if;

  if p_scope = 'applicant' then
    if v_reference.applicant_consent_withdrawn_at is not null then
      return jsonb_build_object('reference_id', p_reference_id, 'scope', p_scope, 'already_withdrawn', true);
    end if;

    update public.application_references
       set applicant_consent_withdrawn_at = now(),
           status = case when status in ('not_requested','requested') then 'withdrawn' else status end,
           updated_at = now()
     where id = p_reference_id;

    update public.application_reference_tokens
       set revoked_at = coalesce(revoked_at, now())
     where reference_id = p_reference_id
       and used_at is null
       and revoked_at is null;

    v_event_type := 'reference_applicant_consent_withdrawn';
  else
    if v_reference.referee_consent_status = 'withdrawn' then
      return jsonb_build_object('reference_id', p_reference_id, 'scope', p_scope, 'already_withdrawn', true);
    end if;
    if v_reference.status <> 'received' or v_reference.referee_consent_status <> 'granted' then
      raise exception 'reference_referee_consent_not_withdrawable' using errcode = '23514';
    end if;

    update public.application_references
       set referee_consent_status = 'withdrawn',
           referee_consent_withdrawn_at = now(),
           response_payload_ciphertext = null,
           updated_at = now()
     where id = p_reference_id;

    v_event_type := 'reference_referee_consent_withdrawn';
  end if;

  insert into public.application_events (
    application_id, actor_user_id, actor_type, event_type, safe_metadata
  )
  values (
    p_application_id, v_actor, 'staff', v_event_type,
    jsonb_build_object('reference_id', p_reference_id, 'scope', p_scope)
  );

  return jsonb_build_object('reference_id', p_reference_id, 'scope', p_scope, 'withdrawn', true);
end;
$function$;
revoke all on function public.withdraw_application_reference_consent(uuid, uuid, text)
  from public, anon;
grant execute on function public.withdraw_application_reference_consent(uuid, uuid, text)
  to authenticated;

notify pgrst, 'reload schema';
