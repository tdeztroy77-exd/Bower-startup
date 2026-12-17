import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const referenceRoute = readFileSync(new URL("../app/api/applications/[id]/references/[referenceId]/route.ts", import.meta.url), "utf8")
const screeningRoute = readFileSync(new URL("../app/api/applications/[id]/screenings/[screeningId]/route.ts", import.meta.url), "utf8")
const screeningList = readFileSync(new URL("../app/api/applications/[id]/screenings/route.ts", import.meta.url), "utf8")
const migration = readFileSync(new URL("../supabase-setup/76-application-consent-withdrawal-commands.sql", import.meta.url), "utf8")
const foundation = readFileSync(new URL("../supabase-setup/72-applications-onboarding-foundation.sql", import.meta.url), "utf8")
const evidence = readFileSync(new URL("../supabase-setup/73-application-evidence-consent-and-mime-hardening.sql", import.meta.url), "utf8")

test("reference withdrawal is scoped to the application and requires manage_references", () => {
  assert.match(referenceRoute, /manage_references/)
  assert.match(referenceRoute, /withdraw_application_reference_applicant_consent/)
  assert.match(referenceRoute, /withdraw_application_reference_referee_consent/)
  assert.match(referenceRoute, /WITHDRAWAL_TYPES/)
  assert.match(migration, /private\.has_application_permission\(p_application_id, 'manage_references'\)/)
})

test("applicant withdrawal revokes unused response tokens and hides pending reference", () => {
  assert.match(migration, /applicant_consent_withdrawn_at = now\(\)/)
  assert.match(migration, /status in \('not_requested','requested'\) then 'withdrawn'/)
  assert.match(migration, /update public\.application_reference_tokens[\s\S]*?used_at is null/)
  assert.match(migration, /reference_applicant_consent_withdrawn/)
})

test("referee withdrawal requires prior consent and hides the encrypted response", () => {
  assert.match(migration, /v_consent_status <> 'granted'/)
  assert.match(migration, /referee_consent_status = 'withdrawn'/)
  assert.match(migration, /referee_consent_withdrawn_at = now\(\)/)
  assert.match(migration, /reference_referee_consent_withdrawn/)
  assert.match(evidence, /referee_consent_status = 'withdrawn'/)
})

test("screening withdrawal cancels pending work and records consent withdrawal", () => {
  assert.match(screeningRoute, /withdraw_application_screening_consent/)
  assert.match(migration, /private\.has_application_permission\(p_application_id, 'review_screening'\)/)
  assert.match(migration, /when v_status in \('pending','in_progress'\) then 'cancelled'/)
  assert.match(migration, /consent_withdrawn_at = now\(\)/)
  assert.match(migration, /screening_consent_withdrawn/)
  assert.match(evidence, /consent_withdrawn_at is null/)
})

test("screening reads suppress the classification after consent withdrawal", () => {
  assert.match(screeningList, /consent_withdrawn_at/)
  assert.match(screeningList, /result_classification: row\.consent_withdrawn_at \? null/)
})

test("the reference status constraint permits an explicit withdrawn state", () => {
  assert.match(foundation, /'declined','withdrawn'/)
})
