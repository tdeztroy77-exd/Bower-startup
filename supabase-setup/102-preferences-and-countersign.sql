-- ============================================================
-- 102-preferences-and-countersign.sql
--
-- 1. user_profiles.preferences: jsonb store for personal preference switches.
--    The settings page already reads and writes this column; the column was
--    missing from the schema, so preferences could not persist.
-- 2. esign_requests countersigned copy delivery status, so the landlord can
--    see whether the signed copy reached both parties by email.
--
-- Idempotent. Safe to re-run.
-- ============================================================

alter table public.user_profiles
  add column if not exists preferences jsonb not null default '{}'::jsonb;

alter table public.esign_requests
  add column if not exists countersigned_email_status text
    check (countersigned_email_status is null or countersigned_email_status in ('sent', 'failed', 'skipped')),
  add column if not exists countersigned_email_sent_at timestamptz;

notify pgrst, 'reload schema';
