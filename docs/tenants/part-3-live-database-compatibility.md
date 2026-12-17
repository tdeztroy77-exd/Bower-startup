# Part 3 — Live Database Compatibility Map

Status: read-only inspection of the live Bower Supabase project on 2026-12-17. No schema changes were applied.

## Database identity and migration baseline

- Supabase project: `kgxyhvzimgybgpuvbcry` (Bower / RELEVANTMFS).
- Latest recorded migration: `20261212204559` — `atomic_property_create_with_management`.
- The live database contains the existing property, unit, company, management-arrangement, tenant, tenant-user, portal-token, document, payment, M-Pesa and e-signature tables.
- No `rental_applications`, `application_*`, `unit_reservations`, `tenancies`, `tenancy_occupants`, or `tenant_households` table exists in the live public schema.
- The live database has `tenants` and `tenant_users`; do not infer that repository-side household work has already been deployed.

## Existing tenant and occupancy contract

The live `tenants` table currently has:
- identity: `id`, `user_id`, `full_name`, `first_name`, `last_name`, `email`, `phone`, `national_id`;
- emergency contact: name, phone and email;
- legacy tenancy terms: `lease_start_date`, `lease_end_date`, `monthly_rent`, `deposit_amount`;
- property context: `property_id`, `unit_id`, `company_id`, `assigned_member_id`, `management_arrangement_id`;
- `status` constrained to `active`, `inactive`, `pending`;
- blind-index columns for email and phone.

Important constraints:
- `tenants.user_id` is NOT NULL and references `auth.users` with ON DELETE CASCADE. This is the legacy landlord/workspace ownership field; it must not be populated with an applicant's Firebase UID or treated as the applicant's own login identity.
- `tenants.phone` and `tenants.full_name` are NOT NULL.
- The tenant table still combines identity and tenancy/occupancy fields.
- `tenant_users` and `tenant_portal_tokens` are separate portal-access structures. Application intake must not create portal access as a side effect.

The existing trigger `tenants_refresh_unit_occupancy` calls `refresh_property_unit_occupancy()`. Unit occupancy is derived from `tenants.status = 'active'`; it is not derived from a separate tenancy aggregate. The property-unit guard prevents a unit with active tenants from being vacated or retired.

Part 3 must therefore:
1. Keep draft, submitted, screening, offer and reservation records out of `tenants`.
2. Never set a tenant to `active` merely because an offer was accepted.
3. Avoid creating a `tenants` row until the identity-link/create operation has been explicitly designed against the Parts 1–2 identity schema.
4. Keep conversion in `pending_activation` and defer occupancy activation to Part 4.
5. Preserve the legacy tenant occupancy trigger until a tested dual-source migration exists.

## Property and management arrangement contract

- `properties.user_id` is NOT NULL and identifies the property owner/workspace owner.
- `properties.company_id` is nullable.
- `property_units` references `properties`; operational status is `vacant`, `occupied`, `maintenance`, or `inactive`.
- `property_management_arrangements` contains `property_id`, optional `unit_id`, `company_id`, `service_scope`, `status`, `lead_member_id`, and `assigned_member_id`.
- Active arrangement status is `active`; `service_scope` is a text array and may be empty (all services) or include `leasing`.
- Arrangement trigger rejects overlapping active/pending arrangements for matching property/unit/service/date scopes.
- Arrangement foreign keys restrict unit deletion and company deletion; property deletion cascades arrangements.

Use the explicit selected arrangement on an application. Validate property match, unit scope, active dates/status, leasing service scope, company membership and assignment. Never select an arbitrary arrangement when multiple candidates exist.

## Identity and authorization functions confirmed

- `private.current_bower_user_id()` is the canonical Bower identity resolver. It validates the Firebase issuer/audience/email_verified/authenticated claims and resolves Firebase UID through `private.firebase_identity_links`; legacy Supabase issuer tokens resolve through `auth.uid()`.
- `public.company_role(company_id, user_id)` resolves owner as admin and active team membership roles.
- `private.can_access_property_service(property_id, unit_id, services)` checks property ownership/company membership and active management-arrangement service scope.
- `private.can_manage_property_service(property_id, unit_id, services)` additionally limits staff actions by company role: admin/manager, leasing-capable agent, and service-matched accountant. It does not, by itself, enforce a specific arrangement's assigned-member field.
- `private.can_access_property_unit(property_id, unit_id)` checks unit scope but not leasing service scope.
- `public.is_company_member_current(company_id)` uses `private.current_bower_user_id()`.

Security implications:
- New RLS policies must use the Bower identity resolver and existing property service helpers, not assume raw `auth.uid()` is the app identity.
- Property service helpers do not enforce arrangement-level assignment. Part 3 needs an additional application-specific assignment/delegation check.
- Accountant access must not imply access to applicant identity, references, screening results or document contents.
- Viewer access may be read-only and redacted; inbox projections must not expose encrypted PII or sensitive payloads.

## Existing documents and Storage contract

- `documents` stores metadata with `user_id`, optional property/unit/tenant/management-arrangement references and a `file_url` text column.
- The `documents` bucket is private, with a 10 MiB file-size limit and an allow-list of PDF, Word, common image and text MIME types.
- Existing `storage.objects` policies scope the documents bucket to the first folder matching `private.current_bower_user_id()`.
- Existing `documents` RLS includes owner policies and property-service policies.
- Do not store applicant evidence as public URLs. Part 3 must either extend storage policies for an application-scoped private path or introduce a dedicated private application bucket with explicit application-level authorization. Reusing the existing bucket without changing its path/access contract would block delegated reviewers or risk incorrect access.

## Additive Part 3 migration boundary

The first migration may introduce application-domain records and their own RLS, but must not:
- alter the current tenant occupancy trigger;
- insert or mutate tenant records during intake or offer acceptance;
- create tenant portal users/tokens;
- create rent payments, payment schedules, M-Pesa records or e-signature requests;
- assume household tables exist;
- silently grant applicant-facing Data API access to application tables.

The canonical tenancy and occupant tables must be introduced only after the Part 1–2 tenant identity/household migration contract is reconciled. Conversion code remains blocked until that seam is tested.

## Verification performed

Read-only queries inspected:
- public table inventory and migration history;
- tenant, tenant-user, tenant-portal-token, property, unit and document columns;
- tenant/property/unit/management-arrangement constraints and foreign keys;
- occupancy and document triggers;
- tenant, tenant-user, document, property-arrangement and property-unit RLS policies;
- Bower identity, company-role, property-access and property-service helper definitions;
- Storage bucket metadata and document-object policies.

No SQL DDL, data mutation, migration application, merge, PR or deployment was performed.


## Part 3 foundation authored after discovery

The additive draft migration is now present at `supabase-setup/72-applications-onboarding-foundation.sql`. It creates the application, applicant, reference, screening, document, offer, event, permission-grant, intake-token, reservation and minimum tenancy tables. It also defines Bower identity/property-service authorization helpers, application/reviewer assignment checks, encrypted payload columns, a private evidence bucket, append-only events, server-only lifecycle writes and a unit-row-lock reservation guard.

Important deployment boundary:
- This SQL file is committed to the feature branch only. It has not been executed against the live database.
- Authenticated table access is read-only; all application writes are intended to pass through server commands using service-role access after explicit authorization.
- No tenant row, tenant portal token, rent payment, M-Pesa transaction, e-signature or unit occupancy status is changed by the migration.
- The live database does not yet contain the household tables, but the feature branch includes migrations 63–71 that create `tenant_households` and `household_members`. Migration 72 is sequenced after those migrations and links tenancy occupants to `household_members.id`, preserving occupant-only records whose `tenant_id` is null.
- The application evidence bucket is private and scoped by application UUID. Applicant token upload remains a server-side workflow, not a public Storage policy.

Static schema-contract assertions are included in `tests/application-schema-contract.test.mjs` and wired into CI. These assertions do not replace PostgreSQL migration execution, RLS role-matrix tests or concurrent reservation tests on an isolated database.


## Parts 1–2 branch schema integration

The feature branch already contains the prerequisite tenant identity and household migrations:
- Migration 63 creates `tenant_households` and `household_members`.
- `household_members.tenant_id` is nullable for occupant-only records; primary leaseholders and co-tenants are constrained to have a tenant identity.
- Household member roles include primary leaseholder, co-tenant, approved occupant, dependant, guarantor, emergency contact and authorised visitor.
- Migration 69 hardens household workspace access, identity/role constraints and primary-leaseholder uniqueness.
- Migration 70 moves private tenant profile data into `tenant_private_details.payload_ciphertext` and makes sensitive identity/contact tables server-only.
- Migration 71 retires legacy plaintext identity/emergency-contact columns from `tenants`.

Migration 72 is authored after this sequence. It adds `tenancies.household_id` and `tenancy_occupants.household_member_id`; its integrity triggers require approved household members and ensure the household's property/company/primary tenant matches the tenancy. It does not force occupant-only members into `tenants`.


## Conversion execution constraint discovered in migration 68

The Parts 1–2 workspace-integrity trigger on `tenant_households` and `household_members` requires `private.current_bower_user_id()` to resolve a signed-in Bower user. A bare service-role write does not provide that user context and must not be used to create household records.

The eventual conversion command must therefore execute inside the authenticated Firebase-backed user context, with a permission-checked server/RPC boundary. It must atomically:
1. create or explicitly link the primary tenant identity;
2. persist the encrypted private tenant payload using the server-only `tenant_private_details` contract from migration 70;
3. create/attach the household and approved primary-leaseholder member under the authenticated actor context;
4. link the applicant to the tenant identity;
5. create the `pending_activation` tenancy and its household-member occupant links;
6. append the conversion event and mark the application converted.

Do not split these writes into unrelated client requests. The tenant/household/tenancy conversion must roll back as one transaction if any step fails. Part 4 remains responsible for activation and unit occupancy.


## Read-only migration readiness audit — 2026-12-18

The live project was rechecked after the Part 3 branch changes. This was inspection only; no DDL, DML, migration application or storage mutation was performed.

- Database engine: PostgreSQL 17.11; project status reported healthy.
- Latest recorded migration remains `20261212204559` (`atomic_property_create_with_management`).
- The repository setup scripts `63` through `72` are not recorded as applied in the live migration history.
- None of the expected identity/household/private-data/application tables from this sequence currently exist in the live public schema.
- The live tenant table contains 20 rows. Legacy emergency-contact names and phone numbers are populated on all 20; emergency-contact email and national ID values are empty in the inspected rows. No actual PII was returned or copied into this report.
- The existing tenant occupancy refresh triggers remain installed and continue to derive occupancy from active `tenants` rows.
- The private `application-documents` bucket does not yet exist.

### Required sequence and new safeguards

1. Apply migration 63 before 64–69. It creates the tenant identity and household tables referenced by later scripts.
2. Migration 65 copies legacy emergency-contact data into `tenant_emergency_contacts`. It now preserves phone/email-only records too, using a non-empty fallback display name where the legacy name is absent.
3. Apply migrations 66–69. Migration 64 already enforces one active/pending primary leaseholder per household with a partial unique index. Migration 69 additionally prevents one tenant from being primary in multiple households; its approval command locks the household and requires the existing primary to be explicitly moved out before replacement. The duplicate household-level index was removed from migration 69. Migration 64 remains the household-level uniqueness backstop; migration 69 adds the cross-household tenant uniqueness rule.
4. Apply migration 70 to create the encrypted private-details table and restrict direct browser-role access to sensitive tables.
5. Configure the encryption key registry before running the private-data backfill. Run the dry-run, inspect count-only output, then run `--apply`; confirm all rows are encrypted and decryptable.
6. Migration 71 now has a database-side preflight before dropping legacy columns. It refuses to proceed if emergency contacts were not copied, any protected child-table values remain plaintext/invalid, legacy national IDs lack encrypted replacements, or private profile payloads are missing.
7. Only after 63–71 are verified should migration 72 be considered. It depends on `tenant_households` and `household_members` and adds the application/offer/reservation/pending-tenancy foundation.

The backfill helper's dry-run path was also corrected: an existing encrypted profile row no longer short-circuits the same tenant's national-ID inspection/counting.

### Household primary-leaseholder invariant

Migration 64 already enforces one active/pending primary leaseholder per household with a partial unique index on `household_id`. Migration 69 adds the complementary unique rule preventing the same tenant from being primary in multiple households, plus an explicit move-out-before-replacement transition guard. The duplicate household-level index was removed from migration 69.

### Existing Supabase advisory baseline

The current project issue scan reported warnings that predate this unapplied sequence:
- leaked-password protection is disabled;
- one Firebase identity-link RLS policy has an init-plan performance warning;
- eight existing public SECURITY DEFINER helper functions are executable by authenticated users;
- multiple permissive RLS policies are reported across existing tables;
- `pg_trgm` is installed in the public schema.

These are existing project-wide findings, not proof that migrations 63–79 have been applied. They need a separate targeted review; this audit did not modify those unrelated policies or functions.

### Remaining migration validation gates

- SQL parser/runtime execution on an isolated PostgreSQL/Supabase branch.
- Actual RLS role-matrix tests using Firebase-backed Bower identities.
- Backfill dry-run and apply counts after encryption keys are configured.
- Verification of ciphertext contexts by decrypting every migrated value.
- Foreign-key and trigger behavior tests against existing tenant/property/unit data.
- Storage policy checks for private application documents.
- Reservation and household concurrency tests.

A successful GitHub CI build is not a substitute for these database checks. No live migration is approved or applied by this document.


The application schema also includes `application_reference_tokens`, a service-role-only table for hashed, expiring, revocable, single-use reference-response tokens. It is not readable by authenticated or anonymous roles.


Migration 70 removes the obsolete tenant contact and identifier lookup indexes because ciphertext is randomized and canonical blind-index lookup is not yet implemented. Migration 73 adds separate applicant/referee consent-withdrawal timestamps, bounded encrypted evidence payloads, and a storage/document MIME allowlist restricted to PDF, JPEG, PNG and WebP.


Migration 74 adds server-only database commands for reference request creation and single-use responses, consent-aware screening records, and document metadata/review operations. Migration 75 removes direct authenticated reads from the application-documents bucket, adds audited download events, and scopes document review to the application id in the route. Downloads are now short-lived signed URLs issued by the server.


Migration 74 records applicant reference and screening consent timestamps inside PostgreSQL commands. Clients provide the explicit consent action and consent version, not a timestamp. The migration remains unapplied pending isolated SQL execution.

Migration 76 adds a permission-scoped reference consent withdrawal command. Applicant withdrawal revokes unused reference links; referee withdrawal records the withdrawal timestamp and suppresses the stored response from the API.

Migration 77 allows encrypted reference contact/response payloads to be nulled after consent withdrawal while preserving non-PII status and audit events. Applicant withdrawal erases both payloads; referee withdrawal erases the submitted response.



Migration 78 adds a permission-checked screening consent withdrawal command. It cancels pending or in-progress screening and records the withdrawal timestamp; the migration remains unapplied.


Migration 79 adds permission-checked application status transitions, offer issuance and one-time applicant offer responses. It creates hashed offer-response tokens, enforces one held reservation per unit, blocks reservations where a pending-activation or active tenancy exists, and gives accepted offers a 48-hour reservation window. The expiry RPC and bearer-protected `/api/cron/expire-application-offers` endpoint are staged; `CRON_SECRET` and a Vercel Cron schedule are not configured yet. Migration 79 remains unapplied.
