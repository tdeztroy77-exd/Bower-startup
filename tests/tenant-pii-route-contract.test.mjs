import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8")

test("tenant identity list/detail endpoints encrypt writes and decrypt reads", () => {
  const list = read("../app/api/tenants/route.ts")
  const detail = read("../app/api/tenants/[id]/route.ts")
  assert.match(list, /encryptRow\("tenants"/)
  assert.match(list, /decryptRow\("tenants"/)
  assert.match(detail, /encryptRow\("tenants"/)
  assert.match(detail, /decryptRow\("tenants"/)
})

test("payment, contact and profile projections decrypt tenant PII server-side", () => {
  const payments = read("../app/api/payments/route.ts")
  const contacts = read("../app/api/contacts/route.ts")
  const profile = read("../app/api/profile/route.ts")
  assert.match(payments, /decryptRow\("tenants"/)
  assert.match(contacts, /decryptRow\("tenants"/)
  assert.match(profile, /decryptRow\("user_profiles"/)
  assert.match(profile, /encryptRow\("user_profiles"/)
})

test("C2B validation uses a blind index, not plaintext substring matching", () => {
  const validation = read("../app/api/mpesa/c2b/validation/route.ts")
  assert.match(validation, /blindIndexCandidates/)
  assert.match(validation, /phone_blind_index/)
  assert.doesNotMatch(validation, /ilike\("phone"/)
})

test("C2B confirmation encrypts payer identity and stores an allowlisted payload", () => {
  const confirmation = read("../app/api/mpesa/c2b/confirmation/route.ts")
  assert.match(confirmation, /encryptRow\("c2b_transactions"/)
  assert.match(confirmation, /safeC2bPayload/)
  assert.doesNotMatch(confirmation, /raw:\s*args\.body/)
})

test("STK Push encrypts payer phone and redacts provider response", () => {
  const stk = read("../app/api/mpesa/stkpush/route.ts")
  assert.match(stk, /encryptRow\("mpesa_transactions"/)
  assert.match(stk, /ResponseCode:/)
  assert.doesNotMatch(stk, /raw_response:\s*result/)
})

test("tenant private profile update uses a transactional SQL command", () => {
  const route = read("../app/api/tenants/[id]/personal-data/route.ts")
  const migration = read("../supabase-setup/80-tenant-application-security-reconciliation.sql")
  assert.match(route, /update_tenant_identity_profile/)
  assert.match(migration, /create or replace function public\.update_tenant_identity_profile/)
  assert.match(migration, /security definer[\s\S]*set search_path = pg_catalog/)
})

test("lease expiry SQL does not read tenant name or contact columns", () => {
  const migration = read("../supabase-setup/80-tenant-application-security-reconciliation.sql")
  const functionBody = migration.split("create or replace function public.run_lease_expiry_scan()")[1]
  assert.ok(functionBody)
  assert.doesNotMatch(functionBody, /t\.(full_name|first_name|last_name|email|phone)/i)
})


test("document metadata encrypts filenames and decrypts nested tenant projections", () => {
  const list = read("../app/api/documents/route.ts")
  const detail = read("../app/api/documents/[id]/route.ts")
  assert.match(list, /encryptRow\("documents"/)
  assert.match(list, /decryptRow\("documents"/)
  assert.match(detail, /encryptRow\("documents"/)
  assert.match(detail, /decryptRow\("documents"/)
  assert.match(detail, /decryptRow\("tenants"/)
})

test("tenant private-data commands enforce bounded allowlisted bodies and parent scope", () => {
  const route = read("../app/api/tenants/[id]/personal-data/route.ts")
  assert.match(route, /readJsonObject/)
  assert.match(route, /update_tenant_identity_profile/)
  assert.match(route, /ownedContact/)
  assert.match(route, /eq\("tenant_id", params.id\)/)
})

test("reconciliation decrypts encrypted payer and tenant fields before matching", () => {
  const route = read("../app/api/reconciliation/match/route.ts")
  const c2b = read("../app/api/mpesa/c2b/confirmation/route.ts")
  assert.match(route, /decryptRow\("c2b_transactions"/)
  assert.match(route, /decryptRow\("tenants"/)
  assert.match(c2b, /decryptRow\("tenants"/)
})

test("M-Pesa status does not return raw provider payloads to the browser", () => {
  const route = read("../app/api/mpesa/status/route.ts")
  assert.doesNotMatch(route, /select\("id, status, result_desc, raw_response/)
  assert.match(route, /raw_response: \{/)
})


test("migration 71 is validation-only and migration 81 owns destructive cleanup", () => {
  const gate = read("../supabase-setup/71-tenant-retire-legacy-private-columns.sql")
  const retire = read("../supabase-setup/81-tenant-retire-legacy-private-columns.sql")
  assert.doesNotMatch(gate, /drop column/i)
  assert.match(gate, /C2B payer PII/)
  assert.match(retire, /drop column if exists national_id/)
  assert.match(retire, /C2B payer PII/)
})


test("atomic tenant identity RPC rejects plaintext and updates blind indexes", () => {
  const route = read("../app/api/tenants/[id]/personal-data/route.ts")
  const migration = read("../supabase-setup/80-tenant-application-security-reconciliation.sql")
  assert.match(route, /p_email_blind_index: encryptedBase\.email_blind_index/)
  assert.match(route, /p_phone_blind_index: encryptedBase\.phone_blind_index/)
  assert.match(migration, /p_full_name is null or p_full_name !~ v_envelope_pattern/)
  assert.match(migration, /p_email_blind_index is null/)
  assert.match(migration, /p_phone_blind_index is null/)
  assert.match(migration, /email_blind_index = p_email_blind_index/)
  assert.match(migration, /phone_blind_index = p_phone_blind_index/)
})


test("operational notes, maintenance and SMS content are encrypted at rest", () => {
  const notes = read("../app/api/notes/route.ts")
  const noteDetail = read("../app/api/notes/[id]/route.ts")
  const maintenance = read("../app/api/maintenance/route.ts")
  const maintenanceDetail = read("../app/api/maintenance/[id]/route.ts")
  const sms = read("../app/api/sms/route.ts")
  const cronSms = read("../app/api/cron/sms/route.ts")
  assert.match(notes, /encryptRow\("notes"/)
  assert.match(notes, /decryptRow\("notes"/)
  assert.match(noteDetail, /encryptRow\("notes"/)
  assert.match(maintenance, /encryptRow\("maintenance_requests"/)
  assert.match(maintenanceDetail, /decryptRow\("maintenance_requests"/)
  assert.match(sms, /encryptRow\("sms_messages"/)
  assert.match(sms, /decryptRow\("sms_messages"/)
  assert.match(cronSms, /encryptRow\("sms_messages"/)
})

test("C2B live stream decrypts payer details before emitting SSE events", () => {
  const stream = read("../app/api/paybill/stream/route.ts")
  assert.match(stream, /decryptRow\("c2b_transactions"/)
  assert.match(stream, /Cache-Control.*no-store/)
  assert.match(stream, /clearInterval\(interval\)/)
})

test("tenant invite validates the encrypted tenant email before linking an auth identity", () => {
  const invite = read("../app/api/tenants/[id]/invite/route.ts")
  assert.match(invite, /decryptRow\("tenants"/)
  assert.match(invite, /Invite email must match the tenant contact email on file/)
})


test("PII plan and migration gates include notes, maintenance and SMS free text", () => {
  const plan = read("../lib/crypto/pii-columns.ts")
  const validation = read("../supabase-setup/71-tenant-retire-legacy-private-columns.sql")
  const retirement = read("../supabase-setup/81-tenant-retire-legacy-private-columns.sql")
  assert.match(plan, /table: "notes"/)
  assert.match(plan, /table: "maintenance_requests"/)
  assert.match(plan, /table: "sms_messages"/)
  assert.match(validation, /Note title\/content still contains plaintext personal data/)
  assert.match(validation, /Maintenance personal data remains plaintext/)
  assert.match(validation, /SMS recipient or message content remains plaintext/)
  assert.match(retirement, /SMS recipient or message content remains plaintext/)
})


test("tenant portal helper decrypts tenant identity before portal workflows use it", () => {
  const resolver = read("../lib/portal/resolve.ts")
  const maintenance = read("../app/api/portal/[token]/maintenance/route.ts")
  const payment = read("../app/api/portal/[token]/pay/route.ts")
  const backup = read("../app/api/backup/schedule/route.ts")
  const avatar = read("../app/api/profile/avatar/route.ts")
  assert.match(resolver, /decryptRow\("tenants"/)
  assert.match(maintenance, /encryptRow\("maintenance_requests"/)
  assert.match(payment, /encryptRow\("mpesa_transactions"/)
  assert.match(backup, /encryptRow\("user_profiles"/)
  assert.match(avatar, /encryptRow\("user_profiles"/)
})


test("legacy tenant internal notes are included in the encrypted PII plan and migration gates", () => {
  const plan = read("../lib/crypto/pii-columns.ts")
  const validation = read("../supabase-setup/71-tenant-retire-legacy-private-columns.sql")
  const retirement = read("../supabase-setup/81-tenant-retire-legacy-private-columns.sql")
  assert.match(plan, /table: "tenants",[\s\S]*?column: "notes"/)
  assert.match(validation, /Tenant internal notes still contain plaintext personal data/)
  assert.match(retirement, /Tenant internal notes still contain plaintext personal data/)
})


test("household identity is encrypted without copying ciphertext across tenant AAD contexts", () => {
  const plan = read("../lib/crypto/pii-columns.ts")
  const migration63 = read("../supabase-setup/63-tenant-identity-and-households.sql")
  const migration68 = read("../supabase-setup/68-tenant-household-workspace-integrity.sql")
  const validation = read("../supabase-setup/71-tenant-retire-legacy-private-columns.sql")
  const retirement = read("../supabase-setup/81-tenant-retire-legacy-private-columns.sql")
  assert.match(plan, /table: "tenant_households"/)
  assert.match(plan, /table: "household_members"/)
  assert.match(migration63, /tenant_id uuid references public\.tenants\(id\) on delete restrict/)
  assert.match(migration63, /household_member_identity_check/)
  assert.ok(migration68.includes("copy ciphertext across column contexts"))
  assert.match(validation, /Household member personal data remains plaintext/)
  assert.match(retirement, /Household member personal data remains plaintext/)
})

test("household screens use server APIs for protected household and member records", () => {
  const list = read("../app/dashboard/tenants/households/page.tsx")
  const detail = read("../app/dashboard/tenants/households/[id]/page.tsx")
  const tenantHousehold = read("../app/dashboard/tenants/[id]/household/page.tsx")
  const householdApi = read("../app/api/tenants/households/[id]/route.ts")
  const membersApi = read("../app/api/tenants/households/[id]/members/route.ts")
  assert.ok(list.includes('fetch("/api/tenants/households"'))
  assert.ok(detail.includes("/api/tenants/households/"))
  assert.ok(tenantHousehold.includes("/api/tenants/"))
  assert.ok(householdApi.includes("mapHousehold("))
  assert.ok(membersApi.includes('encryptRow("household_members"'))
})

test("household primary leaseholder concurrency is enforced by both API and database", () => {
  const migration69 = read("../supabase-setup/69-tenant-household-permission-and-concurrency-hardening.sql")
  const memberApi = read("../app/api/tenants/households/[id]/members/route.ts")
  assert.match(migration69, /household_members_one_primary_per_household_idx/)
  assert.match(migration69, /occupancy_status in \('pending','approved'\)/)
  assert.match(memberApi, /This household already has a pending or approved primary leaseholder/)
  assert.match(memberApi, /Leaseholders and co-tenants must be linked to a tenant identity/)
})
