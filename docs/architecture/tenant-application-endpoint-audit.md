# Tenant and application endpoint audit

Scope reviewed: the 19 new tenant/application endpoints in PR #59, the two modified tenant routes, and the existing tenant PII consumers touched by the encryption plan (contacts, payments, profile, documents, M-Pesa and reconciliation). This is a code-level review against the branch head; live RLS execution cannot be certified until migrations 63–81 are applied in a controlled environment.

## Route inventory

| Route | Methods | Control / review result |
|---|---|---|
| /api/applications | GET, POST | Authenticated; list is RLS-scoped; draft creation uses transactional SQL command; strict field allowlist and bounded body. |
| /api/applications/[id] | GET | Authenticated; metadata projection; private permission summary; row visibility depends on application RLS. |
| /api/applications/[id]/applicants | GET, POST | Permission-gated private identity; consent required; encrypted applicant payload; bounded body; SQL command enforces draft/primary rules. |
| /api/applications/[id]/events | GET | Authenticated, paginated, no-store; event visibility depends on application_events RLS. |
| /api/applications/[id]/documents | GET, POST | Permission-gated; MIME signature and extension validation; 10 MB cap; private Storage; encrypted filename/reviewer metadata; compensating object delete on DB failure. |
| /api/applications/[id]/documents/[documentId]/download | GET | Parent + document ID scoped; permission-gated; 60-second signed URL; download audit required before returning URL. |
| /api/applications/[id]/documents/[documentId]/review | PATCH | Permission-gated; bounded strict body; encrypted reviewer note; SQL command handles state transition. |
| /api/applications/[id]/references | GET, POST | Permission-gated; strict fields; applicant consent recorded; encrypted contact payload; token hash only. |
| /api/applications/[id]/references/[referenceId]/withdraw | POST | Permission-gated; application and reference IDs supplied; SQL command checks state and erasure policy. |
| /api/public/application-references/respond | POST | Public one-time token; same-origin; token hashed; response encrypted; consent version required; generic invalid/expired response. |
| /api/applications/[id]/screenings | GET, POST | Review permission; applicant consent and version required; SQL command validates applicant/application relationship. |
| /api/applications/[id]/screenings/[screeningId] | PATCH | Bounded body; screening ID is checked against application before update; SQL command checks reviewer authority and consent withdrawal. |
| /api/applications/[id]/status | PATCH | Decision permission; strict target-state allowlist; transition occurs in SQL command. |
| /api/applications/[id]/offers | GET, POST | Financial-term permission separated from offer-management permission; encrypted terms; SQL command issues versioned offer and tokens. |
| /api/public/application-offers/details | POST | Public token lookup; same-origin; token hash only; no-store/no-referrer; decrypts only valid offer terms. |
| /api/public/application-offers/respond | POST | Public one-time token; same-origin; acceptance consent version required; SQL command enforces expiry and reservation state. |
| /api/cron/expire-application-offers | GET | Service-role cron endpoint; bearer CRON_SECRET compared in constant time; SQL expiry command restricted to service_role. |
| /api/tenants/[id]/personal-data | GET, PUT, POST, PATCH, DELETE | Tenant identity permission; decrypted projection; bounded allowlisted request bodies; profile update moved to one SQL transaction; service-role child actions check child + tenant scope. |
| /api/tenants | GET, POST | Tenant row reads decrypt; inserts encrypt and generate blind indexes; workspace access remains RLS-controlled. |
| /api/tenants/[id] | GET, PUT, DELETE | Tenant row reads decrypt; writes encrypt; deletion archives only inactive tenants. Workspace access remains RLS-controlled. |
| /api/contacts | GET | Tenant identity values decrypt only server-side; tenant rows returned only when identity-management permission is true; emergency contacts read through service role after permission checks. |
| /api/payments | GET, POST | Joined tenant PII is decrypted server-side; existing payment/property/tenant ownership checks remain. |
| /api/profile | GET, PATCH | User profile name/phone decrypt on read and encrypt/blind-index on write; team membership fields remain separately scoped. |
| /api/documents | GET, POST | Document names encrypt/decrypt; nested tenant projection decrypts; private Storage object paths are converted to short-lived signed URLs. |
| /api/documents/[id] | GET, PUT, DELETE | Document name and nested tenant projection decrypt; updates encrypt; object path constrained to caller folder; delete is owner-scoped. |
| /api/mpesa/c2b/validation | POST | Provider IP/secret boundary; tenant phone match uses blind-index candidates, not plaintext ILIKE. |
| /api/mpesa/c2b/confirmation | POST | Provider callback boundary; payer PII encrypted; raw callback reduced to allowlisted settlement fields; tenant candidates decrypted only in server memory. |
| /api/mpesa/stkpush | POST | Authenticated tenant ownership and amount checks; payer phone encrypted with blind index; raw provider response allowlisted. |
| /api/mpesa/status | GET | Caller-owned transaction lookup; raw provider body is not returned; stored response is allowlisted. |
| /api/notes and /api/notes/[id] | GET, POST, PUT, DELETE | Note title/content encrypt on write and decrypt on authorized read; tenant relation decrypts server-side. |
| /api/maintenance and /api/maintenance/[id] | GET, POST, PUT, DELETE | Maintenance free text and contractor details encrypt on write; tenant relation decrypts server-side. |
| /api/sms | GET, POST | Recipient phone, message body and provider error encrypt at rest; tenant/profile reads decrypt before provider send. |
| /api/cron/sms | GET, POST | Tenant/profile PII decrypts server-side; SMS history encrypts; cron secret uses constant-time comparison. |
| /api/paybill/stream | GET (SSE) | C2B payer PII decrypts before authenticated stream emission; stream timers clean up on cancellation and response is no-store. |
| /api/tenants/[id]/invite | POST, DELETE | Tenant email decrypts and must match requested invite email before linking auth identity. |
| /api/tenants/[id]/portal-link | POST, DELETE | Tenant lookup selects only ID; raw one-time token returned once, only hash stored. |
| /api/tenants/households | GET, POST | Household names decrypt on read and encrypt on create; property scope is checked server-side. |
| /api/tenants/households/[id] | GET, PATCH | Household/member reads decrypt with context-specific keys; workspace and property permissions are checked before updates. |
| /api/tenants/households/[id]/members | POST | Linked tenant identities remain normalized by foreign key; occupant-only identity/contact fields encrypt before insert. |
| /api/tenants/households/[id]/members/[memberId] | PATCH | Membership status transitions are permission checked; primary leaseholder transitions use the database command and unique index. |
| /api/tenants/[id]/household | GET | Tenant household relationships are read through the server API and household labels decrypt before response. |
| /api/portal/[token]/maintenance | POST | One-time portal token resolution decrypts tenant identity server-side; rate-limited; maintenance title/description/notes encrypted before insert. |
| /api/portal/[token]/pay | POST | Portal token binds tenant and invoice; amount comes from invoice; phone decrypts server-side; M-Pesa phone encrypted before transaction insert. |
| /api/backup/schedule, /api/profile/avatar | GET, POST | Profile metadata updates pass through the PII encryption row helper; avatar bytes are sanitized and owner-folder scoped. |
| /api/dashboard/activity, /api/dashboard/leases | GET | Tenant, note and maintenance projections decrypt before building dashboard feed. |
| /api/export, /api/export/accounting, /api/reports/owner-statement | GET | Export/report tenant, profile, document, note, maintenance and SMS fields decrypt server-side; private download responses are no-store. |
| /api/reconciliation/match | POST | Caller-owned transaction; encrypted transaction and tenant PII decrypted server-side before matching; save remains a scoped SQL command. |

## Release blockers and residual verification

1. **Database not migrated:** migrations 63–81 are not applied to the live Bower project. The new tenant/application endpoints will not be production-ready until the schema, RLS, grants, Storage bucket and RPCs are installed and verified.
2. **Backfill dry-run required:** run the existing tenant-private backfill and the new PII-column backfill in dry-run mode after schema installation. Compare source/destination emergency-contact counts, verify every encrypted envelope and every required blind index, and inspect sanitized provider-payload counts. Do not apply migration 81 until this is clean.
3. **Migration 81 is destructive:** the expanded preflight now checks tenant, profile, M-Pesa, C2B and document PII plus blind indexes and provider payload redaction. Still inspect dependencies/views/functions before applying it.
4. **Public token abuse controls:** public offer/reference endpoints rely on 256-bit one-time tokens and same-origin checks but do not yet use a shared distributed rate limiter. The existing in-memory limiter is per-instance and is not a production-grade distributed control. Add a shared rate-limit store before opening public intake broadly.
5. **Full repository PII consumer sweep:** CI now includes a static scan across all application routes, dashboard pages and components for direct PII reads/writes on tenants, user_profiles, documents, C2B, STK, notes, maintenance and SMS tables. Tenant directory/detail screens now consume the server-side tenant and payment APIs rather than reading encrypted columns directly from the browser. Review and resolve every scan finding, then extend the same audit to reports, dashboard direct queries, exports, backups, notifications and integrations before migration 81.
6. **Live acceptance tests:** test company roles, property/unit/service scopes, cross-tenant and wrong-parent IDs, revoked consent, signed document expiry, concurrent offer acceptance, callback replay/idempotency, and M-Pesa reconciliation using test records after migrations are applied.

## Decision

Keep PR #59 in draft until the residual gates above are cleared. This audit is not approval to apply migrations or deploy. The production database currently retains its existing tenant and emergency-contact records unchanged.