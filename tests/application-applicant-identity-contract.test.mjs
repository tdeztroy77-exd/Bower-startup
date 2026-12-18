import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const route = readFileSync(new URL("../app/api/applications/[id]/applicants/route.ts", import.meta.url), "utf8")
const migration = readFileSync(new URL("../supabase-setup/72-applications-onboarding-foundation.sql", import.meta.url), "utf8")
const offerMigration = readFileSync(new URL("../supabase-setup/79-application-offers-and-lifecycle-commands.sql", import.meta.url), "utf8")

test("applicant identity uses the same stable encryption context for writes and reads", () => {
  assert.ok(route.includes('context: "application_applicants.identity_payload"'))
  assert.ok(route.includes("JSON.parse(decryptField(row.identity_payload_ciphertext"))
  assert.ok(route.includes("const canViewPrivate = access.data === true"))
  assert.ok(route.includes("!row.consent_withdrawn_at && row.identity_payload_ciphertext"))
})

test("applicant identity ciphertext is only selected for private-data permission", () => {
  assert.ok(route.includes('? "id, applicant_role, applicant_kind, consent_version, consented_at, consent_withdrawn_at, submitted_at, created_at, identity_payload_ciphertext"'))
  assert.ok(route.includes(' : "id, applicant_role, applicant_kind, consent_version, consented_at, consent_withdrawn_at, submitted_at, created_at"'))
  assert.ok(migration.includes("identity_payload_ciphertext text not null"))
  assert.ok(offerMigration.includes("a.consent_withdrawn_at is null"))
})
