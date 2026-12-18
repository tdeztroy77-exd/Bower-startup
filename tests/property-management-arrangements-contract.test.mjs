import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const migration = await readFile(join(here, "../supabase-setup/86-management-arrangement-concurrency-guard.sql"), "utf8")
const createApi = await readFile(join(here, "../app/api/properties/[id]/management-arrangements/route.ts"), "utf8")
const updateApi = await readFile(join(here, "../app/api/properties/[id]/management-arrangements/[arrangementId]/route.ts"), "utf8")
const panel = await readFile(join(here, "../components/property-management-panel.tsx"), "utf8")

test("management agreements serialize overlap checks per property", () => {
  assert.match(migration, /pg_advisory_xact_lock\(hashtextextended\(new\.property_id::text, 9131\)\)/)
  assert.match(migration, /daterange\(a\.effective_from[\s\S]*?daterange\(new\.effective_from/)
  assert.match(migration, /a\.unit_id is null or new\.unit_id is null or a\.unit_id = new\.unit_id/)
  assert.match(migration, /a\.service_scope && new\.service_scope/)
  assert.match(migration, /management_agreement_scope_overlaps_existing_agreement/)
  assert.match(migration, /v_is_service_role boolean/)
  assert.match(migration, /v_actor is null and not v_is_service_role/)
  assert.match(migration, /if not v_is_service_role then[\s\S]*?management_agreement_requires_company_admin_or_manager/)
})

test("management agreements preserve property, company and creator identity", () => {
  assert.match(migration, /new\.property_id is distinct from old\.property_id/)
  assert.match(migration, /new\.company_id is distinct from old\.company_id/)
  assert.match(migration, /new\.created_by is distinct from old\.created_by/)
  assert.match(migration, /agreement_unit_must_be_an_active_unit_of_property/)
  assert.match(migration, /lead_member_must_be_active_workspace_member_of_agency/)
  assert.match(migration, /assigned_member_must_be_active_workspace_member_of_agency/)
  assert.match(migration, /join public\.workspace_memberships wm/)
  assert.match(migration, /wm\.status = 'active'/)
})

test("management agreement UI and APIs support multiple scoped arrangements", () => {
  assert.match(createApi, /property_management_arrangements/)
  assert.match(createApi, /unit_id/)
  assert.match(createApi, /service_scope/)
  assert.match(createApi, /fee_model/)
  assert.match(createApi, /company_id/)
  assert.match(updateApi, /export const PUT/)
  assert.match(updateApi, /export const DELETE/)
  assert.match(panel, /eligibleWorkspaces\.map/)
  assert.match(panel, /units\.filter/)
  assert.match(panel, /service_scope/)
  assert.match(panel, /Edit management agreement/)
})
