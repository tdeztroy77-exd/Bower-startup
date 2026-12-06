# Supabase setup scripts

These are the SQL files for a Supabase-hosted install. Read `../db/README.md`
first — it explains the two provisioning paths, the patch log in
`lib/system.ts`, the security model and how to add a migration.

## How to apply

1. Create the project and note the project URL and anon key.
2. Run the bootstrap prerequisites before numbered patches.
3. Apply numbered patches in the exact order registered in `../lib/system.ts`.
   Do not use alphabetical filename order: patch numbers are reused and later
   company patches have explicit dependencies (26 → 27 → 28).
4. If a statement fails, stop and inspect the error and database state before
   continuing. Do not blindly skip a failed statement.
5. Confirm the patches are recorded by checking the app's systems screen or the
   `patches` table (both are internal; the public site never exposes them).

## Rules

- Do not rename an applied file. The patch runner tracks patch IDs and filenames.
- Do not edit an applied file to change behaviour — add the next numbered file
  and register it in `PATCH_LOG`.
- Keep storage buckets private. The `documents` bucket must remain
  `public = false`.
- Every new table needs `ALTER TABLE … ENABLE ROW LEVEL SECURITY` and a policy
  scoped to `auth.uid()`.
