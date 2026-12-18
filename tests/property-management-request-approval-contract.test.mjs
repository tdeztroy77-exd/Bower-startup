import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const migration = await readFile(join(here, "../supabase-setup/88-two-sided-property-management-requests.sql"), "utf8")
const requestApi = await readFile(join(here, "../app/api/company/management-requests/route.ts"), "utf8")
const approvalApi = await readFile(join(here, "../app/api/properties/[id]/management-arrangements/[arrangementId]/route.ts"), "utf8")
const propertyManagementApi = await readFile(join(here, "../app/api/properties/[id]/management-arrangements/route.ts"), "utf8")
const cancelApi = await readFile(join(here, "../app/api/company/management-requests/[id]/route.ts"), "utf8")
const panel = await readFile(join(here, "../components/property-management-panel.tsx"), "utf8")

test("external management companies can request access without receiving property access", () => {
  assert.match(migration, /status = 'pending'/)
  assert.match(migration, /new_management_company_must_request_property_access_first/)
  assert.match(migration, /private\.can_access_property\(new\.property_id\)/)
  assert.match(requestApi, /requireCompanyMember/)
  assert.match(requestApi, /status: "pending"/)
  assert.match(requestApi, /property_id/)
})

test("property workspace members approve or decline requests before access is activated", () => {
  assert.match(migration, /property_management_arrangements_update_workspace_approval/)
  assert.match(migration, /p\.company_id is null and p\.user_id = private\.current_bower_user_id\(\)/)
  assert.match(migration, /v_property\.company_id is null and v_property\.user_id = v_actor/)
  assert.doesNotMatch(migration, /^\s*p\.user_id = private\.current_bower_user_id\(\)/m)
  assert.match(propertyManagementApi, /!property\.company_id && property\.user_id === userId/)
  assert.match(migration, /workspace_approved_at := now\(\)/)
  assert.match(migration, /workspace_approved_by := v_actor/)
  assert.match(migration, /workspace_approval_can_only_change_agreement_status/)
  assert.match(migration, /workspace_approval_metadata_is_managed_by_the_database/)
  assert.match(approvalApi, /export const PUT/)
  assert.match(panel, /can_approve/)
  assert.match(panel, /Approve request/)
  assert.match(panel, /Decline request/)
})

test("requesting companies can withdraw only their own pending requests", () => {
  assert.match(migration, /requester_can_only_withdraw_pending_request/)
  assert.match(cancelApi, /export const DELETE/)
  assert.match(cancelApi, /created_by", userId/)
  assert.match(cancelApi, /status", "pending/)
})
