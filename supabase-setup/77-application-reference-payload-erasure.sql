-- Part 3: permit encrypted reference payload erasure after consent withdrawal.

alter table public.application_references
  alter column contact_payload_ciphertext drop not null;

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
