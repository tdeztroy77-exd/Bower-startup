import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const route = readFileSync(new URL("../app/api/applications/[id]/applicants/route.ts", import.meta.url), "utf8")
const migration = readFileSync(new URL("../supabase-setup/72-applications-onboarding-foundation.sql", import.meta.url), "utf8")

test("applicant intake encrypts identity data on the Node server before calling SQL", () => {
  assert.match(route, /export const runtime = "nodejs"/)
  assert.match(route, /UUID_PATTERN\.test\(params\.id\)/)
  assert.match(route, /encryptField\(JSON\.stringify\(identity\)/)
  assert.match(route, /context: "application_applicants\.identity_payload"/)
  assert.match(route, /p_identity_payload_ciphertext: ciphertext/)
  assert.doesNotMatch(route, /SUPABASE_SERVICE_ROLE_KEY|createServiceClient/)
})

test("applicant intake requires explicit consent and strict identity field allowlists", () => {
  assert.match(route, /body\.consent !== true/)
  assert.match(route, /body\.consent_version/)
  assert.match(route, /IDENTITY_FIELDS/)
  assert.match(route, /unsupported fields/)
  assert.match(route, /legal_name/)
  assert.match(route, /organisation_name/)
})

test("applicant command is draft-only, scope-checked, and appends a PII-free event", () => {
  assert.match(migration, /create or replace function public\.add_rental_application_applicant\(/)
  assert.match(migration, /private\.current_bower_user_id\(\)/)
  assert.match(migration, /private\.can_manage_rental_application\(p_application_id\)/)
  assert.match(migration, /v_status <> 'draft'/)
  assert.match(migration, /application_applicant_added|applicant_added/)
  assert.match(migration, /'applicant_role', v_applicant\.applicant_role/)
  assert.match(migration, /identity_payload_ciphertext/)
  assert.match(migration, /p_identity_payload_ciphertext !~/)
  assert.match(migration, /grant execute on function public\.add_rental_application_applicant\([\s\S]*to authenticated/i)
})

test("applicant identity writes fail closed when encryption keys are unavailable", () => {
  assert.match(route, /instanceof FieldEncryptionError/)
  assert.match(route, /No identity details were saved/)
})
