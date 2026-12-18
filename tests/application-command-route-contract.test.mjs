import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const route = readFileSync(new URL("../app/api/applications/route.ts", import.meta.url), "utf8")
const migration = readFileSync(new URL("../supabase-setup/72-applications-onboarding-foundation.sql", import.meta.url), "utf8")

test("application inbox only returns non-sensitive application metadata", () => {
  assert.match(route, /from\("rental_applications"\)/)
  assert.match(route, /application_reference, status, source, property_id, unit_id/)
  assert.doesNotMatch(route, /identity_payload_ciphertext|contact_payload_ciphertext|result_payload_ciphertext|reviewer_note_ciphertext/)
})

test("draft creation uses the Firebase-authenticated Bower SQL command", () => {
  assert.match(route, /withAuth\(/)
  assert.match(route, /supabase\.rpc\("create_rental_application_draft"/)
  assert.doesNotMatch(route, /createServiceClient|SUPABASE_SERVICE_ROLE_KEY/)
  assert.match(migration, /create or replace function public\.create_rental_application_draft\(/)
  assert.match(migration, /private\.current_bower_user_id\(\)/)
  assert.match(migration, /grant execute on function public\.create_rental_application_draft\([\s\S]*to authenticated/i)
})

test("draft creation rejects unsupported fields and validates property scope server-side", () => {
  assert.match(route, /unsupported fields/)
  assert.match(route, /isUuid\(body\.property_id\)/)
  assert.match(route, /isIsoDate\(body\.requested_move_in_date\)/)
  assert.match(migration, /private\.can_manage_property_service\(p_property_id, p_unit_id, array\['leasing'\]::text\[\]\)/)
  assert.match(migration, /application_agent_assignment_required/)
  assert.match(migration, /application_reviewer_assignment_requires_manager/)
})

test("draft creation appends an audit event in the same SQL transaction", () => {
  assert.match(migration, /insert into public\.rental_applications[\s\S]*insert into public\.application_events[\s\S]*application_created/)
  assert.match(migration, /return jsonb_build_object\([\s\S]*application_reference/)
})
