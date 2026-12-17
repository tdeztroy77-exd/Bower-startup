-- Part 3: consent withdrawal, encrypted evidence metadata and MIME hardening.
-- Apply only after migration 72. No live application data is expected yet.

do $$
begin
  if to_regclass('public.application_references') is null
     or to_regclass('public.application_screenings') is null
     or to_regclass('public.application_documents') is null
     or to_regclass('public.application_reference_tokens') is null then
    raise exception 'Apply migration 72 before migration 73';
  end if;

  if not exists (
    select 1 from storage.buckets where id = 'application-documents'
  ) then
    raise exception 'The private application-documents bucket from migration 72 is missing';
  end if;
end $$;

alter table public.application_references
  add column if not exists applicant_consent_withdrawn_at timestamptz,
  add column if not exists referee_consent_withdrawn_at timestamptz;

alter table public.application_references
  drop constraint if exists application_references_consent_withdrawal_check;
alter table public.application_references
  add constraint application_references_consent_withdrawal_check check (
    (applicant_consent_withdrawn_at is null or applicant_consented_at is not null)
    and (
      (referee_consent_status = 'withdrawn' and referee_consent_withdrawn_at is not null)
      or
      (referee_consent_status <> 'withdrawn' and referee_consent_withdrawn_at is null)
    )
  );

alter table public.application_references
  drop constraint if exists application_references_contact_payload_size_check;
alter table public.application_references
  add constraint application_references_contact_payload_size_check
  check (length(contact_payload_ciphertext) between 24 and 30000);

alter table public.application_references
  drop constraint if exists application_references_response_payload_size_check;
alter table public.application_references
  add constraint application_references_response_payload_size_check
  check (response_payload_ciphertext is null or length(response_payload_ciphertext) between 24 and 30000);

alter table public.application_screenings
  add column if not exists consent_withdrawn_at timestamptz;

alter table public.application_screenings
  drop constraint if exists application_screenings_consent_withdrawal_check;
alter table public.application_screenings
  add constraint application_screenings_consent_withdrawal_check check (
    consent_withdrawn_at is null
    or status in ('cancelled','completed','unable_to_complete')
  );

alter table public.application_references
  drop constraint if exists application_references_received_metadata_check;
alter table public.application_references
  add constraint application_references_received_metadata_check check (
    status <> 'received'
    or (
      referee_consent_status in ('granted','withdrawn')
      and response_payload_ciphertext is not null
      and responded_at is not null
    )
  );

alter table public.application_screenings
  drop constraint if exists application_screenings_result_payload_size_check;
alter table public.application_screenings
  add constraint application_screenings_result_payload_size_check
  check (result_payload_ciphertext is null or length(result_payload_ciphertext) between 24 and 30000);

alter table public.application_screenings
  drop constraint if exists application_screenings_reviewer_note_size_check;
alter table public.application_screenings
  add constraint application_screenings_reviewer_note_size_check
  check (reviewer_note_ciphertext is null or length(reviewer_note_ciphertext) between 24 and 10000);

alter table public.application_documents
  drop constraint if exists application_documents_filename_size_check;
alter table public.application_documents
  add constraint application_documents_filename_size_check
  check (length(original_filename_ciphertext) between 24 and 2000);

alter table public.application_documents
  drop constraint if exists application_documents_reviewer_note_size_check;
alter table public.application_documents
  add constraint application_documents_reviewer_note_size_check
  check (reviewer_note_ciphertext is null or length(reviewer_note_ciphertext) between 24 and 10000);

alter table public.application_documents
  drop constraint if exists application_documents_supported_mime_check;
alter table public.application_documents
  add constraint application_documents_supported_mime_check
  check (mime_type in ('application/pdf','image/jpeg','image/png','image/webp'));

-- Keep the storage bucket allowlist exactly aligned with the document table.
update storage.buckets
   set allowed_mime_types = array['application/pdf','image/jpeg','image/png','image/webp']::text[]
 where id = 'application-documents';


comment on column public.application_references.applicant_consent_withdrawn_at is
  'Timestamp when the applicant withdrew consent to contact or retain a reference response.';
comment on column public.application_references.referee_consent_withdrawn_at is
  'Timestamp when the referee withdrew consent after initially granting it.';
comment on column public.application_documents.original_filename_ciphertext is
  'AES-256-GCM encrypted original filename; never store the supplied filename in plaintext.';
