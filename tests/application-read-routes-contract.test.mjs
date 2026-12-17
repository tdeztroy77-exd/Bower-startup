import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const detail = readFileSync(new URL("../app/api/applications/[id]/route.ts", import.meta.url), "utf8")
const events = readFileSync(new URL("../app/api/applications/[id]/events/route.ts", import.meta.url), "utf8")
const applicants = readFileSync(new URL("../app/api/applications/[id]/applicants/route.ts", import.meta.url), "utf8")
const applicantList = applicants.slice(applicants.indexOf("export const GET"), applicants.indexOf("export const POST"))

test("application detail returns only safe workspace metadata under withAuth and RLS", () => {
  assert.match(detail, /withAuth\(/)
  assert.match(detail, /from\("rental_applications"\)/)
  assert.match(detail, /application_reference, status, source, property_id, unit_id/)
  assert.doesNotMatch(detail, /identity_payload_ciphertext|national_id|email|phone/)
})

test("application timeline returns append-only safe event fields in chronological order", () => {
  assert.match(events, /withAuth\(/)
  assert.match(events, /from\("application_events"\)/)
  assert.match(events, /order\("created_at", \{ ascending: true \}\)/)
  assert.match(events, /safe_metadata/)
  assert.doesNotMatch(events, /actor_user_id|identity_payload_ciphertext/)
})

test("applicant identity ciphertext is selected only for private-data permission", () => {
  assert.match(applicantList, /const canViewPrivate = access\.data === true/)
  assert.match(applicantList, /const columns = canViewPrivate/)
  assert.match(applicantList, /identity_payload_ciphertext/)
  assert.match(applicantList, /!row\.consent_withdrawn_at && row\.identity_payload_ciphertext/)
  assert.match(applicantList, /application_applicants\.identity_payload/)
  assert.match(applicantList, /withAuth\(/)
})
