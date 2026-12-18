import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const migration = await readFile(join(here, "../supabase-setup/87-protect-legal-ownership-and-preserve-company-landlord-links.sql"), "utf8")
const propertyApi = await readFile(join(here, "../app/api/properties/[id]/route.ts"), "utf8")
const transferMigration = await readFile(join(here, "../supabase-setup/84-property-ownership-transfer-history.sql"), "utf8")
const initialOwnerWriter = await readFile(join(here, "../supabase-setup/45-require-legal-owner-on-property-save.sql"), "utf8")

test("normal property edits cannot change existing legal-owner identity or shares", () => {
  assert.match(migration, /replace_property_party_roles_unchecked/)
  assert.match(migration, /select \\* into v_property[\\s\\S]*?for update/)
  assert.match(migration, /property_relationship_management_forbidden/)
  assert.match(migration, /v_existing_owner_count > 0/)
  assert.match(migration, /v_requested_owners is distinct from v_existing_owners/)
  assert.match(migration, /legal_ownership_changes_require_recorded_transfer/)
  assert.match(migration, /create trigger guard_property_party_role_mutations_before_write/)
  assert.match(migration, /before insert or update or delete on public\.property_party_roles/)
  assert.match(propertyApi, /update_property_with_management/)
  assert.match(transferMigration, /record_property_ownership_transfer/)
  assert.match(transferMigration, /set_config\\('app\\.bower_ownership_transfer', 'on', true\\)/)
  assert.match(migration, /current_setting\\('app\\.bower_ownership_transfer', true\\) = 'on'/)
  assert.match(migration, /Ownership transfers are recorded events, not independent evidence/)
})

test("existing properties without recorded owners can receive their initial allocation", () => {
  assert.match(migration, /if v_existing_owner_count > 0 then/)
  assert.match(migration, /replace_property_party_roles_unchecked\(p_property_id, p_relationships\)/)
  assert.match(initialOwnerWriter, /ownership_shares_must_total_exactly_100/)
  assert.match(initialOwnerWriter, /property_requires_at_least_one_legal_owner/)
})

test("management updates preserve other companies' landlord-property CRM links", () => {
  assert.match(migration, /delete from public\.managed_landlord_properties[\s\S]*?where property_id = p_property_id[\s\S]*?and company_id = p_company_id/)
  assert.doesNotMatch(migration, /delete from public\.managed_landlord_properties where property_id = p_property_id;/)
})
