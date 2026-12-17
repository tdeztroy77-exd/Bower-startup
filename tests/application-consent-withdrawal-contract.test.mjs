import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const screeningRoute = readFileSync(new URL("../app/api/applications/[id]/screenings/[screeningId]/route.ts", import.meta.url), "utf8")
const screeningList = readFileSync(new URL("../app/api/applications/[id]/screenings/route.ts", import.meta.url), "utf8")
const migration = readFileSync(new URL("../supabase-setup/78-application-screening-consent-withdrawal.sql", import.meta.url), "utf8")
const evidence = readFileSync(new URL("../supabase-setup/73-application-evidence-consent-and-mime-hardening.sql", import.meta.url), "utf8")

test("screening withdrawal is scoped to the application and requires review_screening", () => {
  assert.match(screeningRoute, /withdraw_application_screening_consent/)
  assert.match(migration, /private\.has_application_permission\(p_application_id, 'review_screening'\)/)
  assert.match(migration, /where s\.id = p_screening_id[\s\S]*?and s\.application_id = p_application_id/)
})

test("screening withdrawal cancels pending work and records the timestamp", () => {
  assert.match(migration, /when v_status in \('pending','in_progress'\) then 'cancelled'/)
  assert.match(migration, /consent_withdrawn_at = now\(\)/)
  assert.match(migration, /screening_consent_withdrawn/)
  assert.match(evidence, /consent_withdrawn_at is null/)
})

test("screening reads suppress the classification after consent withdrawal", () => {
  assert.match(screeningList, /consent_withdrawn_at/)
  assert.match(screeningList, /result_classification: row\.consent_withdrawn_at \? null/)
})
