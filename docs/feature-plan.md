# Feature plan — signature, statements, accounting, late fees, SMS

Status as of this build. "Done" means the route, the storage, the UI and a test
exist — not that it has been used against a live provider.

## Phase 1 — shipped in this build

| Feature | Storage | Routes | UI | Test |
| --- | --- | --- | --- | --- |
| E-signature | `esign_requests`, `esign_events` (23) | create/list/void, public sign, signed download | tenant Documents → Send for signature; public `/sign/[token]`; tenant Signatures panel with status, signed copy, withdraw | certificate appended to a real docx, hash + audit fields present |
| Owner statement PDF | none (derived) | `GET /api/reports/owner-statement` | Reports → month picker + PDF | PDF header + aggregation |
| Accounting export | none (derived) | `GET /api/export/accounting` | Settings → Data → format + date range | journals balance, codes map, 3 formats |
| Late fees | `late_fee_policies`, `late_fee_charges` (24) | policy GET/PATCH, apply now, daily cron | Finances → Late fees; columns in finance and tenant tables; appears in portal balance and journals | grace, flat, percent, cap, zero guards |
| SMS reminders | `sms_settings`, `sms_messages` (25) | settings GET/PATCH, send, history, daily cron | tenant SMS card; Settings → Notifications | copy, phone normalisation, refuses to fake a send |

## Phase 2 — shipped in this build

1. **Countersigned copy by email — DONE.** After a signature is finalized, the
   signed `.docx` is emailed to the signer and to the workspace owner (owner
   copy can be switched off in Settings → Email → Email me a signed copy). Each
   send is recorded in `document_deliveries` and the outcome is on
   `esign_requests.countersigned_email_status` (102). The tenant Signatures
   panel shows whether the copy went out.
2. **Signature status on the tenant list — DONE.** `GET /api/tenants` adds
   `signature_status` (`unsigned` / `viewed` / `signed`) from the latest
   non-withdrawn signing request; the tenant card shows it as a pill.
3. **SMS delivery receipts — DONE.** Public webhook `POST /api/webhooks/sms`
   (form or JSON from Africa's Talking) moves a message from `sent` to
   `delivered` or `failed`, adds `delivered_at` and indexes `provider_ref`
   (103). Set `SMS_WEBHOOK_SECRET` and use
   `/api/webhooks/sms?secret=<value>` as the callback URL.
4. **Accounting connections — PARTIAL.** QuickBooks OAuth is built; Xero is
   not.
5. **Per-property late-fee policy — DONE.** A `late_fee_policies` row with
   `property_id` set overrides the workspace default for that property (104).
   The Finances late-fee card has an "Applies to" property picker; the apply
   job picks the property override first.
6. **Owner statement per property — DONE.** The Reports month picker also has
   a property picker, each property page has its own statement button, and a
   whole-portfolio statement now has a property column on every row.

## Rollout order

1. Apply migrations 23, 24, 25, 92–104 (runner patch ids `p_2026_12_003` to
   `p_2026_12_015`).
2. Set `SUPABASE_SERVICE_ROLE_KEY` (signing, late fees, SMS log).
3. Set `CRON_SECRET`, deploy the cron entries in `vercel.json`.
4. Set `AFRICASTALKING_USERNAME` / `AFRICASTALKING_API_KEY` / `SMS_SENDER_ID`
   for SMS, and `SMS_WEBHOOK_SECRET` + the callback URL for receipts.
5. Set `RESEND_API_KEY` / `EMAIL_FROM` for invitations, signing requests and
   countersigned copies.
6. Smoke test: sign a receipt (not a lease) first; generate a statement for one
   property and for the portfolio; export a one-month journal; set a default
   policy and one property override; send one SMS to your own phone and check
   a receipt.

## Acceptance criteria

- A tenant can open a signing link on a phone, sign, and download a docx whose
  last page carries their name, the time, the IP and the original hash.
- After signing, both parties get the signed docx by email and the request
  records the delivery outcome (never fails the signature).
- A statement PDF for a month with no activity still renders (empty sections,
  not an error).
- Every journal row set balances to zero.
- Running the late-fee cron twice in a day applies each fee once; a property
  override changes only that property's fee.
- With SMS credentials removed, the UI says "not configured" and the log shows
  `skipped` — never `sent`.
