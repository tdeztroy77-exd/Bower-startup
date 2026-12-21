-- ============================================================
-- 104-property-late-fee-policy.sql
--
-- Per-property late-fee policy override.
--
-- A row with property_id null is the workspace default policy (one per user).
-- A row with property_id set overrides the default for that property only.
--
-- Idempotent. Safe to re-run.
-- ============================================================

alter table public.late_fee_policies
  add column if not exists property_id uuid references public.properties(id) on delete cascade;

-- The old primary key allowed only one row per user. Replace it with a unique
-- index that allows one default row (property_id null) plus one row per
-- property. NULLS NOT DISTINCT makes two default rows collide as expected.
alter table public.late_fee_policies drop constraint if exists late_fee_policies_pkey;

create unique index if not exists late_fee_policies_user_property_unique
  on public.late_fee_policies (user_id, property_id) nulls not distinct;

notify pgrst, 'reload schema';
