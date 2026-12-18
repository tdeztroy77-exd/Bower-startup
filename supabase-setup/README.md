# Supabase database migrations

Supabase Postgres is Bower's only application database. The numbered SQL files
in this directory are the canonical schema-change history.

Read [the database operations guide](../db/README.md) before changing schema.

## Applying a migration

1. Confirm the target Supabase project by matching its project URL to the
   deployed Vercel `NEXT_PUBLIC_SUPABASE_URL`. Do not use the dashboard display
   name as the project identity.
2. Inspect the live tables, columns, constraints, indexes, triggers, grants,
   RLS policies and existing records affected by the change.
3. Add a new numbered SQL file. The current tenant/application review sequence extends through migration 81. Never edit or rename a migration already
   applied to a live environment.
4. Test the SQL against the current schema in a transaction and verify the
   expected result before applying it.
5. Apply the migration through the connected Supabase migration workflow.
   Supabase migration history is authoritative; the legacy in-app
   `PATCH_LOG` is not the migration registry.
6. Verify the resulting schema and permissions with read-only SQL queries.
7. Deploy code that depends on the migration only after the migration is
   confirmed in the target environment.

## Tenant PII and application reconciliation

The tenant/application sequence is 63–81. Migration 71 is a validation-only backfill gate. Migration 80 adds the atomic tenant
profile update command and removes tenant names from the lease-expiry SQL scan.
Migration 81 repeats the full preflight and is the only migration that retires
legacy columns, after the application sequence and complete consumer audit.

After the tenant schema and encryption prerequisites are installed, run both
backfills in dry-run mode and review their count-only reports:

- `pnpm db:tenant-private-backfill` migrates legacy tenant profile payloads,
  national identifiers and child contact/address records.
- `pnpm db:pii-backfill` encrypts every protected column declared by
  `lib/crypto/pii-columns.ts` (including tenant/profile, documents, notes,
  maintenance, household and SMS fields), populates required blind indexes, verifies
  existing ciphertext and redacts legacy M-Pesa provider payloads.

Only run either script with `--apply` after verifying the dry-run counts,
backing up the target database and confirming both encryption and blind-index
keys are backed up securely. Migration 81 remains blocked until every legacy
source value has a verified encrypted destination and all application readers,
tenant APIs, payment matching, documents, profiles and scheduled SQL consumers
have been migrated.

## Security requirements

- Enable RLS on every exposed application table.
- User-scoped application queries must use the Firebase-backed Supabase
  session and the table's Bower workspace policies.
- Service-role access is server-only and must be limited to explicit
  maintenance and provider-callback operations.
- Public intake tables may be written by server-side service clients; do not
  grant browser roles direct access to contact, newsletter, support or roadmap
  submissions.
- Use `SECURITY INVOKER` for exposed RPCs unless a reviewed security design
  proves that elevated privileges are required.
- Every RPC must validate the current Bower identity, workspace ownership,
  input enums and referenced records inside the database transaction.

## Production rules

- Preserve existing records; never invent ownership, tenant, payment or
  management relationships to satisfy a new constraint.
- Keep legal ownership shares at exactly 100%.
- Use additive migrations and explicit backfills with a dry-run first.
- Never run a PII encryption backfill until every affected read/write path,
  scheduled SQL function and provider callback has a verified decrypt/lookup
  strategy.
- Keep private storage buckets private and retain RLS for object access.
