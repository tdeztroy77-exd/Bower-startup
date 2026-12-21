-- Two plans: Starter (KES 1,190 / ~US$9) and Pro (KES 2,490 / ~US$19).
--
-- New users still start a 14-day trial on Pro. When the trial ends they
-- choose Starter or Pro. Existing Pro subscribers keep their current price.
--
-- Idempotent: safe to apply repeatedly.

insert into public.plans
  (code, name, description, price_kes, max_properties, max_tenants, max_team_members, features, sort_order, active)
values
  ('starter', 'Starter', 'For a small landlord getting organised', 1190, 5, 30, 2,
   '["Up to 5 properties and 30 tenants","M-Pesa STK prompts and paybill collection","Rent invoices, receipts and reconciliation queue","Tenant records, leases and documents","Maintenance requests and owner statements","Reports and CSV/JSON export","Email support"]'::jsonb, 1, true),
  ('pro', 'Pro', 'For landlords and teams running a full portfolio', 2490, null, null, 10,
   '["Unlimited properties, units and tenants","Everything in Starter","Electronic signatures and countersigned copies","SMS reminders with delivery receipts","Late fees, including per-property rules","Automations, time tracking and work schedules","Accounting exports, backups and audit logs","New AI tools included as they ship","Priority support"]'::jsonb, 2, true)
on conflict (code) do update set
  name = excluded.name,
  description = excluded.description,
  price_kes = excluded.price_kes,
  max_properties = excluded.max_properties,
  max_tenants = excluded.max_tenants,
  max_team_members = excluded.max_team_members,
  features = excluded.features,
  sort_order = excluded.sort_order,
  active = true;

-- Retire the old tiers rather than deleting them: a subscription may still
-- point at 'solo' or 'agency', and billing history must stay intact.
update public.plans set active = false where code in ('solo', 'agency');

update public.subscriptions
   set plan_code = 'pro',
       updated_at = now()
 where plan_code in ('solo', 'agency');
