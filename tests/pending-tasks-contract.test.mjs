import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, existsSync } from "node:fs"
import { resolve } from "node:path"

const root = resolve(import.meta.dirname, "..")
const read = (path) => readFileSync(resolve(root, path), "utf8")
const exists = (path) => existsSync(resolve(root, path))

test("new migrations exist and are registered in the patch log", () => {
  for (const file of [
    "supabase-setup/102-preferences-and-countersign.sql",
    "supabase-setup/103-sms-delivery-receipts.sql",
    "supabase-setup/104-property-late-fee-policy.sql",
  ]) {
    assert.equal(exists(file), true, file)
  }
  const log = read("lib/system.ts")
  for (const id of ["p_2026_12_012", "p_2026_12_013", "p_2026_12_014", "p_2026_12_015"]) {
    assert.match(log, new RegExp(`id: "${id}"`), id)
  }
  assert.match(read("supabase-setup/102-preferences-and-countersign.sql"), /preferences jsonb/)
  assert.match(read("supabase-setup/103-sms-delivery-receipts.sql"), /'delivered'/)
  assert.match(read("supabase-setup/104-property-late-fee-policy.sql"), /property_id uuid/)
})

test("preferences save stays inside the form and writes only submitted columns", () => {
  const page = read("app/dashboard/settings/page.tsx")
  assert.doesNotMatch(page, /ClickUp/)
  assert.match(page, /name="email_sign_copy_to_owner"/)
  assert.match(page, /<\/form>\s*<\/SettingsCard>/)
  const action = read("lib/actions/settings.ts")
  assert.match(action, /if \(Object\.keys\(extra\)\.length > 0\)/)
  assert.match(action, /patch\.full_name/)
})

test("countersigned copy is emailed and recorded after signing", () => {
  assert.equal(exists("lib/esign/countersign.ts"), true)
  assert.match(read("lib/email/send.ts"), /attachments\?: Array/)
  assert.match(read("lib/esign/countersign.ts"), /sendCountersignedCopy/)
  assert.match(read("lib/esign/countersign.ts"), /document_deliveries/)
  assert.match(read("app/api/sign/[token]/route.ts"), /sendCountersignedCopy/)
  assert.match(read("components/tenant-signatures.tsx"), /countersigned_email_status/)
})

test("tenant list exposes latest signature status", () => {
  const route = read("app/api/tenants/route.ts")
  assert.match(route, /signature_status/)
  assert.match(route, /esign_requests/)
  assert.match(read("app/dashboard/tenants/page.tsx"), /signature_status/)
})

test("sms delivery receipt webhook is public and updates the log", () => {
  assert.equal(exists("app/api/webhooks/sms/route.ts"), true)
  const route = read("app/api/webhooks/sms/route.ts")
  assert.match(route, /delivered/)
  assert.match(route, /provider_ref/)
  assert.match(read("lib/auth/route-policy.ts"), /\/api\/webhooks\//)
})

test("late fee policies support per-property overrides", () => {
  assert.match(read("lib/late-fees/apply.ts"), /overrides\.get\(invoice\.property_id\)/)
  const route = read("app/api/late-fees/route.ts")
  assert.match(route, /property_id/)
  assert.match(route, /user_id,property_id/)
  assert.match(read("components/late-fee-policy-card.tsx"), /Applies to/)
})

test("owner statement supports a property picker and a property column", () => {
  const button = read("components/owner-statement-button.tsx")
  assert.match(button, /properties\?: Array/)
  assert.match(button, /property_id=/)
  assert.match(read("app/dashboard/properties/[id]/page.tsx"), /<OwnerStatementButton propertyId=/)
  assert.match(read("app/dashboard/reports/page.tsx"), /<OwnerStatementButton\s+properties=/)
  assert.match(read("lib/reports/owner-statement.ts"), /"PROPERTY"/)
})
