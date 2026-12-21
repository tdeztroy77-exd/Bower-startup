-- ============================================================
-- 103-sms-delivery-receipts.sql
--
-- SMS delivery receipts: allow the sms_messages log to move from 'sent' to
-- 'delivered' (or 'failed') when the gateway reports the final outcome.
--
-- Idempotent. Safe to re-run.
-- ============================================================

alter table public.sms_messages drop constraint if exists sms_messages_status_check;
alter table public.sms_messages add constraint sms_messages_status_check
  check (status in ('queued', 'sent', 'delivered', 'failed', 'skipped'));

alter table public.sms_messages
  add column if not exists delivered_at timestamptz;

create index if not exists sms_messages_provider_ref_idx
  on public.sms_messages(provider_ref)
  where provider_ref is not null;

notify pgrst, 'reload schema';
