import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const references = readFileSync(new URL("../app/api/applications/[id]/references/route.ts", import.meta.url), "utf8")
const publicResponse = readFileSync(new URL("../app/api/public/application-references/respond/route.ts", import.meta.url), "utf8")
const screenings = readFileSync(new URL("../app/api/applications/[id]/screenings/route.ts", import.meta.url), "utf8")
const screeningDetail = readFileSync(new URL("../app/api/applications/[id]/screenings/[screeningId]/route.ts", import.meta.url), "utf8")
const commands = readFileSync(new URL("../supabase-setup/74-application-reference-screening-document-commands.sql", import.meta.url), "utf8")
const referencePage = readFileSync(new URL("../app/reference/respond/page.tsx", import.meta.url), "utf8")
const referenceForm = readFileSync(new URL("../app/reference/respond/reference-response-form.tsx", import.meta.url), "utf8")

test("reference request requires applicant consent, permission and encrypted contact details", () => {
  assert.match(references, /applicant_contact_consent !== true/)
  assert.match(references, /applicant_consented_at/)
  assert.match(references, /application_has_permission/)
  assert.match(references, /manage_references/)
  assert.match(references, /encryptField/)
  assert.match(references, /application_references\.contact_payload_ciphertext/)
  assert.match(references, /create_application_reference_request/)
  assert.match(references, /randomBytes\(32\)/)
  assert.match(references, /createHash\("sha256"\)/)
})

test("reference reads decrypt only for authorized private-data readers and never return token hashes", () => {
  assert.match(references, /view_private_data/)
  assert.match(references, /decryptField/)
  assert.match(references, /!row\.applicant_consent_withdrawn_at/)
  assert.doesNotMatch(references, /\.select\([^)]*token_hash/)
  assert.doesNotMatch(references, /return\s*\{[^}]*token_hash/s)
})

test("public reference response uses a service-only hashed token command and encrypts responses", () => {
  assert.match(publicResponse, /createServiceClient/)
  assert.match(publicResponse, /isServiceRoleConfigured/)
  assert.match(publicResponse, /createHash\("sha256"\)/)
  assert.match(publicResponse, /submit_application_reference_response/)
  assert.match(publicResponse, /input\.payment_history !== ""/)
  assert.match(publicResponse, /application_references\.response_payload_ciphertext/)
  assert.doesNotMatch(publicResponse, /console\.(log|error).*token/i)
})

test("screening creation requires recorded consent and the screening permission", () => {
  assert.match(screenings, /body\.consent !== true/)
  assert.match(screenings, /review_screening/)
  assert.match(screenings, /create_application_screening/)
  assert.match(screenings, /consent_version/)
})

test("screening results and reviewer notes are encrypted before the SQL command", () => {
  assert.match(screeningDetail, /encryptField/)
  assert.match(screeningDetail, /application_screenings\.result_payload_ciphertext/)
  assert.match(screeningDetail, /application_screenings\.reviewer_note_ciphertext/)
  assert.match(screeningDetail, /complete_application_screening/)
  assert.match(screeningDetail, /eq\("application_id", params\.id\)/)
})

test("reference, screening and document commands are scoped and do not grant anonymous table writes", () => {
  assert.match(commands, /private\.has_application_permission\(p_application_id, 'manage_references'\)/)
  assert.match(commands, /p_applicant_consented_at timestamptz/)
  assert.match(commands, /private\.has_application_permission\(p_application_id, 'review_screening'\)/)
  assert.match(commands, /private\.has_application_permission\(p_application_id, 'manage_documents'\)/)
  assert.match(commands, /grant execute on function public\.submit_application_reference_response\(text, boolean, text, text\) to service_role/)
  assert.match(commands, /revoke all on function public\.submit_application_reference_response\(text, boolean, text, text\) from public, anon, authenticated/)
  assert.match(commands, /insert into public\.application_events/)
})

test("public reference page is no-index, no-referrer and strips the bearer token from the URL", () => {
  assert.match(referencePage, /index: false, follow: false/)
  assert.match(referencePage, /referrer: "no-referrer"/)
  assert.match(referenceForm, /history\.replaceState/)
  assert.match(referenceForm, /window\.location\.hash/)
  assert.match(references, /responseUrl\.hash = rawToken/)
  assert.match(referenceForm, /api\/public\/application-references\/respond/)
  assert.doesNotMatch(referenceForm, /localStorage|sessionStorage/)
})
