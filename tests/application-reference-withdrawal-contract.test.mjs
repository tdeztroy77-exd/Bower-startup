import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const route = readFileSync(new URL("../app/api/applications/[id]/references/[referenceId]/withdraw/route.ts", import.meta.url), "utf8")
const migration = readFileSync(new URL("../supabase-setup/76-application-reference-consent-withdrawal.sql", import.meta.url), "utf8")
const erasure = readFileSync(new URL("../supabase-setup/77-application-reference-payload-erasure.sql", import.meta.url), "utf8")

test("reference withdrawal is authenticated, application-scoped and permission-checked", () => {
  assert.match(route, /withAuth\(/)
  assert.match(route, /manage_references/)
  assert.match(route, /withdraw_application_reference_consent/)
  assert.match(route, /params\.referenceId/)
})

test("applicant withdrawal revokes unused bearer tokens and referee withdrawal suppresses response", () => {
  assert.match(migration, /applicant_consent_withdrawn_at = now\(\)/)
  assert.match(migration, /revoked_at = coalesce\(revoked_at, now\(\)\)/)
  assert.match(migration, /referee_consent_status = 'withdrawn'/)
  assert.match(migration, /referee_consent_withdrawn_at = now\(\)/)
  assert.match(migration, /reference_applicant_consent_withdrawn/)
  assert.match(migration, /reference_referee_consent_withdrawn/)
})

test("consent withdrawal can erase encrypted payloads while retaining non-PII audit metadata", () => {
  assert.match(erasure, /alter column contact_payload_ciphertext drop not null/)
  assert.match(erasure, /application_references_applicant_withdrawal_payload_check/)
  assert.match(erasure, /application_references_referee_withdrawal_payload_check/)
  assert.match(erasure, /response_payload_ciphertext is null/)
  assert.match(erasure, /contact_payload_ciphertext = null/)
  assert.match(erasure, /response_payload_ciphertext = null/)
  assert.match(erasure, /where applicant_consent_withdrawn_at is not null/)
})

test("payload-erasure prerequisites execute before the withdrawal function", () => {
  assert.ok(migration.indexOf("alter column contact_payload_ciphertext drop not null") < migration.indexOf("create or replace function public.withdraw_application_reference_consent"))
  assert.ok(migration.indexOf("application_references_received_metadata_check") < migration.indexOf("create or replace function public.withdraw_application_reference_consent"))
  assert.match(migration, /status = case when status in \('not_requested','requested'\) then 'withdrawn'/)
})
