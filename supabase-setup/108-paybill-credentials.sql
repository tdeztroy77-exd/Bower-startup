-- Store per-account M-Pesa (Daraja) credentials on a paybill / till record:
--   consumer key/secret, passkey, initiator username/password,
--   nominated phone, head office / store short codes, store till number.
--
-- Idempotent: safe to apply repeatedly.

alter table public.paybills
  add column if not exists credentials jsonb default null;

notify pgrst, 'reload schema';
