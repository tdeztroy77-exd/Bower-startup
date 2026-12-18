# Part 3 Schema Discovery & Compatibility Decisions

This note records findings from the Parts 1–2 feature branch at commit `fc3b2af2565a8ffc70737ee521de3a5b9ec7a2f1`. It is a repository-source audit, not a claim that any new migration has been applied to the live Bower database.

## Confirmed existing structures

- `properties` is the property aggregate and has a company workspace relationship.
- `property_units` is the unit aggregate. Its operational statuses are `vacant`, `occupied`, `maintenance`, and `inactive`.
- `property_management_arrangements` scopes management by property and optionally unit, company, service scope and assigned member.
- `tenants` currently combines person identity and legacy tenancy/occupancy attributes: `property_id`, `unit_id`, lease dates, rent/deposit and a status.
- `supabase-setup/53-unit-occupancy-integrity.sql` derives unit occupancy from active rows in `tenants`. It does not derive occupancy from a separate tenancy table.
- `app/api/dashboard/leases/route.ts` reads lease expirations from `tenants.lease_end_date`; it is a legacy lease-expiry view, not a normalized lease aggregate.
- `lib/company/permissions.ts` has role-level permissions for company platform actions, but no application-specific permission actions yet.
- `lib/company/auth.ts` resolves company owner/member identity. Property service scopes are represented by management arrangements and helper functions in the SQL migrations.
- `lib/crypto/field-encryption.ts` provides application-layer encryption and blind-index key registry. New applicant PII must use this established module and never be returned in inbox list queries.
- `supabase-setup/30c-firebase-company-member-policy-helper.sql` resolves current identity through `private.current_bower_user_id()` inside `public.is_company_member_current`. New policy logic must follow the Firebase identity bridge.

## Important gaps

1. No canonical `leases` or `tenancies` table was found in the relevant repository SQL files or API paths. Lease dates and commercial terms are currently stored on `tenants`.
2. The existing unit occupancy trigger is tied directly to `tenants.status = 'active'`. A future normalized tenancy model must migrate occupancy derivation deliberately; simply inserting a new tenancy row will not update occupancy.
3. Existing company role helpers and property management service scopes are separate concepts. Application authorization must check both, not rely only on role.
4. A property may have multiple management arrangements. A single application must bind to the arrangement that covers the leasing service for its property/unit and must not infer a company from whichever arrangement happens to be returned first.
5. The existing tenant API permits direct tenant creation with property/unit/lease fields. Part 3 conversion must not call that generic path without tightening it; otherwise a retry or partial workflow can create duplicate identity/occupancy state.

## Architecture decision: minimum tenancy foundation is part of Part 3

A safe conversion needs a canonical target record. Because no normalized tenancy aggregate exists, Part 3 will introduce the smallest viable `tenancies` foundation alongside applications. Part 4 will extend it into the full lease lifecycle.

Minimum tenancy foundation:
- tenancy identity, workspace, property, unit and management-arrangement references;
- primary tenant identity and status;
- accepted commercial terms copied from the accepted offer (rent, deposit, currency, start/end dates);
- application and accepted-offer references with uniqueness constraints;
- lifecycle state sufficient to distinguish `pending_activation`, `active`, `ended`, `cancelled`;
- created/activated/ended audit metadata.

A separate `tenancy_occupants` relation links the tenant identities that are party to or approved under the tenancy. The primary leaseholder and co-tenants must be explicit; approved occupants can be represented without inventing tenant identities when they are not contractual parties.

Conversion creates a `pending_activation` tenancy, not an active tenancy. It does not create rent schedules, payments, or occupied-unit state. Part 4's activation workflow will verify move-in/lease commencement and atomically activate tenancy and occupancy. This avoids misusing the current `tenants.status` trigger.

## Occupancy migration strategy

- Do not remove or rewrite the current occupancy trigger in Part 3 without a tested migration plan for existing tenant rows.
- Introduce a new tenancy occupancy source only with a compatibility trigger/function that handles existing active legacy tenant assignments and new active tenancies without double counting.
- Keep `property_units.status = maintenance/inactive` protected from occupancy automation.
- Before changing occupancy logic, test legacy rows, pending conversions, activation, move-out, unit transfer, concurrent activation and duplicate active tenancy attempts.
- Part 4 may then migrate the dashboard lease-expiry query from legacy tenant fields to the canonical tenancy source.

## Management arrangement resolution

For a selected property/unit, the server must resolve an active arrangement whose:
- property matches;
- unit is null (property-wide) or matches the selected unit;
- service scope is empty (all services) or contains `leasing`;
- company membership and assignment satisfy current Bower authorization.

If multiple eligible arrangements exist, the application must store the explicit selected arrangement. It must not choose an arbitrary row. Personal-owner properties with no management arrangement retain personal workspace ownership.

## Next implementation gate

Before writing the application SQL migration:
1. Inspect the complete definitions of the Firebase identity resolver, company-role helper, property-access helper and arrangement-scope helper from migrations.
2. Inspect the full `tenants`, `tenant_households`, `documents`, storage policies and occupancy trigger definitions.
3. Confirm the exact management-arrangement columns and the tenant/company/user workspace derivation.
4. Write migration tests against a disposable schema snapshot, including cross-workspace and concurrency cases.

No live migration is applied by this work.


## Live database reconciliation — 2026-12-17

A separate read-only inspection of the live Bower Supabase project confirmed:
- no `tenant_households`, `rental_applications`, `application_*`, `unit_reservations`, `tenancies`, or `tenancy_occupants` tables currently exist in the live public schema;
- `tenants` and `tenant_users` do exist, with the legacy `tenants.user_id` owner/workspace semantics and active-tenant-driven unit occupancy;
- the latest recorded live migration is `20261212204559`.

See `part-3-live-database-compatibility.md` for the full columns, policies, storage and helper-function compatibility map. The Part 3 additive SQL foundation is authored in `supabase-setup/72-applications-onboarding-foundation.sql`, but is not applied. It does not create tenant records or change occupancy. The tenant identity/household rollout must be reconciled before conversion code is implemented.
