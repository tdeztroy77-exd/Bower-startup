import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8")

const api = read("../app/api/tenants/[id]/personal-data/route.ts")
const page = read("../app/dashboard/tenants/[id]/personal/page.tsx")
const tenantDetailPage = read("../app/dashboard/tenants/[id]/page.tsx")
const tenantDocuments = read("../components/tenant-documents.tsx")
const tenantApi = read("../app/api/tenants/[id]/route.ts")
const tenantCollectionApi = read("../app/api/tenants/route.ts")
const tenantEditPage = read("../app/dashboard/tenants/[id]/edit/page.tsx")
const privacy = read("../supabase-setup/70-tenant-private-details-encryption.sql")
const validation = read("../supabase-setup/71-tenant-retire-legacy-private-columns.sql")
const retire = read("../supabase-setup/81-tenant-retire-legacy-private-columns.sql")
const emergencyHistory = read("../supabase-setup/65-tenant-emergency-contact-history.sql")
const backfill = read("../scripts/backfill-tenant-private-details.ts")
const createTenant = read("../app/api/tenants/route.ts")
const updateTenant = read("../app/api/tenants/[id]/route.ts")
const tenantForm = read("../components/tenant-form.tsx")
const piiPlan = read("../lib/crypto/pii-columns.ts")

test("tenant private profile payload is encrypted and decrypted only on the server", () => {
  assert.match(api, /export const runtime = "nodejs"/)
  assert.match(api, /encryptField\(JSON\.stringify\(nextPrivate\)/)
  assert.match(api, /decryptField\(data\.payload_ciphertext/)
  assert.match(api, /tenant_private_details\.payload_ciphertext/)
  assert.match(api, /can_manage_tenant_identity/)
  assert.match(api, /createServiceClient/)
  assert.doesNotMatch(page, /createClient|from\("tenant_private_details"\)/)
})

test("tenant contact values are encrypted before writes and decrypted after reads", () => {
  for (const context of [
    "tenant_contacts.contact_value",
    "tenant_emergency_contacts.full_name",
    "tenant_emergency_contacts.phone",
    "tenant_emergency_contacts.email",
  ]) {
    assert.ok(piiPlan.includes(context), `missing PII plan entry: ${context}`)
    assert.ok(api.includes(context), `missing API encryption context: ${context}`)
  }
  assert.match(api, /contact_value: encryptField/)
  assert.match(api, /full_name: encryptField/)
  assert.match(api, /phone: encryptField/)
  assert.match(api, /email: encryptField/)
})

test("private contact tables are unavailable to browser roles", () => {
  assert.match(privacy, /alter table public\.tenant_private_details enable row level security/)
  assert.ok(privacy.includes("drop index if exists public.tenant_contacts_value_lookup_idx;"))
  assert.ok(privacy.includes("drop index if exists public.tenant_identifiers_blind_idx;"))
  assert.match(privacy, /revoke all on table public\.tenant_private_details from public, anon, authenticated/)
  assert.match(privacy, /revoke all on table public\.tenant_contacts from public, anon, authenticated/)
  assert.match(privacy, /revoke all on table public\.tenant_emergency_contacts from public, anon, authenticated/)
  assert.match(privacy, /revoke all on table public\.tenant_identifiers from public, anon, authenticated/)
  assert.match(privacy, /revoke all on table public\.tenant_addresses from public, anon, authenticated/)
  assert.match(privacy, /grant all on table public\.tenant_contacts to service_role/)
  assert.match(privacy, /grant all on table public\.tenant_emergency_contacts to service_role/)
  assert.match(privacy, /grant execute on function public\.set_tenant_contact_primary\(uuid\) to service_role/)
})

test("legacy private fields are backfilled before their columns are dropped", () => {
  assert.match(backfill, /const apply = process\.argv\.includes\("--apply"\)/)
  assert.match(backfill, /No database values were changed/)
  assert.match(backfill, /tenant_private_details\.payload_ciphertext/)
  assert.match(backfill, /tenant_emergency_contacts/)
  assert.match(backfill, /tenant_identifiers/)
  assert.doesNotMatch(backfill, /privateRowsSkipped \+= 1\s+continue/)
  assert.match(emergencyHistory, /insert into public\.tenant_emergency_contacts/)
  assert.match(emergencyHistory, /coalesce\(nullif\(trim\(t\.emergency_contact_name\), ''\), 'Emergency contact'\)/)
  assert.match(emergencyHistory, /emergency_contact_phone/)
  assert.match(emergencyHistory, /emergency_contact_email/)
  assert.match(emergencyHistory, /nullif\(trim\(t\.emergency_contact_phone\), ''\)/)
  assert.match(emergencyHistory, /nullif\(trim\(t\.emergency_contact_email\), ''\)/)
  assert.match(emergencyHistory, /not exists \([\s\S]*ec\.tenant_id = t\.id/)
  assert.match(piiPlan, /tenant_emergency_contacts\.full_name/)
  assert.match(piiPlan, /tenant_emergency_contacts\.phone/)
  assert.match(piiPlan, /tenant_emergency_contacts\.email/)
  assert.match(backfill, /tenants\.national_id/)
  assert.match(retire, /Destructive cleanup, only after migrations 63-80/)
  assert.doesNotMatch(validation, /drop column/i)
  assert.match(validation, /C2B payer PII/)
  assert.match(retire, /Legacy emergency contacts have not all been copied/)
  assert.match(retire, /Emergency-contact values remain plaintext/)
  assert.match(retire, /Tenant contact values remain plaintext/)
  assert.match(retire, /Tenant address values remain plaintext/)
  assert.match(retire, /Tenant identifier values remain plaintext/)
  assert.match(retire, /Tenant private profile payloads remain plaintext/)
  assert.match(retire, /Legacy national identifiers have not all been migrated/)
  assert.match(retire, /Legacy private tenant profile values have not all been migrated/)
  assert.ok(retire.includes("do $migration81$"))
  assert.ok(retire.includes("end;" + String.fromCharCode(10) + "$migration81$;"))
  assert.match(retire, /v_envelope_pattern constant text/)
  assert.match(retire, /No CASCADE/)
  assert.doesNotMatch(retire, /do \$\s*declare/)
  assert.ok(retire.indexOf("$migration81$;") < retire.indexOf("alter table public.tenants"))
  assert.match(retire, /drop column if exists national_id/)
  for (const field of ["legal_name", "middle_name", "preferred_name", "date_of_birth", "nationality", "postal_address", "emergency_contact_name"]) {
    assert.match(retire, new RegExp(`drop column if exists ${field}`))
  }
})

test("legacy tenant forms and CRUD endpoints no longer write emergency contacts", () => {
  assert.doesNotMatch(createTenant, /emergency_contact_(name|phone|email)/)
  assert.doesNotMatch(updateTenant, /emergency_contact_(name|phone|email)/)
  assert.doesNotMatch(tenantForm, /emergency_contact_(name|phone|email)/)
  assert.doesNotMatch(createTenant, /national_id|id_number/)
  assert.doesNotMatch(updateTenant, /national_id|id_number/)
  assert.match(page, /personal-data/)
})

test("legacy national identifiers are read only through the encrypted server API", () => {
  assert.match(api, /from\("tenant_identifiers"\)/)
  assert.match(api, /tenant_identifiers\.encrypted_value/)
  assert.match(api, /identifiers,/)
  assert.doesNotMatch(tenantDetailPage, /\.select\(\`\s*\*\s*,/)
  assert.match(tenantDetailPage, /fetch\(`\/api\/tenants\/\$\{params.id\}/)
  assert.doesNotMatch(tenantDetailPage, /createClient|\.from\("tenants"\)/)
  assert.match(tenantDocuments, /api\/tenants\/\$\{tenantId\}\/personal-data/)
  assert.doesNotMatch(tenantDocuments, /tenant\?\.national_id/)
})

test("tenant APIs use explicit safe columns instead of wildcard selection", () => {
  assert.doesNotMatch(tenantApi, /\.select\("\*[,"]/)
  assert.doesNotMatch(tenantCollectionApi, /\.select\("\*[,"]/)
  assert.doesNotMatch(tenantEditPage, /\.select\("\*"/)
  assert.match(tenantApi, /TENANT_SELECT/)
  assert.match(tenantCollectionApi, /TENANT_SELECT/)
  assert.match(tenantEditPage, /fetch\(`\/api\/tenants\/\$\{params.id\}/)
  assert.doesNotMatch(tenantEditPage, /createClient|\.from\("tenants"\)/)
  assert.match(tenantApi, /lease_start_date, lease_end_date, monthly_rent/)
})
