import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const migration = await readFile(join(here, "../supabase-setup/89-expose-property-unit-management-capability.sql"), "utf8")

function functionSource(name) {
  const start = migration.indexOf(`create or replace function ${name}`)
  assert.notEqual(start, -1, `missing function ${name}`)
  const bodyStart = migration.indexOf("as $function$", start)
  const end = migration.indexOf("$function$;", bodyStart) + "$function$;".length
  assert.ok(bodyStart > start && end > bodyStart, `incomplete function ${name}`)
  return migration.slice(start, end)
}

test("company-owned property access requires canonical workspace or an explicit relationship", () => {
  const access = functionSource("private.can_access_property(target_property_id uuid)")
  assert.match(access, /p\.company_id is null and p\.user_id = private\.current_bower_user_id\(\)/)
  assert.match(access, /public\.is_company_member\(p\.company_id, private\.current_bower_user_id\(\)\)/)
  assert.match(access, /public\.is_company_member\(tm\.company_id, private\.current_bower_user_id\(\)\)/)
  assert.match(access, /managed_landlord_properties/)
  assert.match(access, /a\.status = 'active'/)
  assert.doesNotMatch(access, /^\s*p\.user_id = private\.current_bower_user_id\(\)/m)
})

test("unit reads preserve legal-owner visibility while management-company access stays unit-scoped", () => {
  const access = functionSource("private.can_access_property_unit(p_property_id uuid, p_unit_id uuid)")
  assert.match(access, /p\.company_id is null and p\.user_id = private\.current_bower_user_id\(\)/)
  assert.match(access, /private\.can_view_legal_owner_property\(p\.id\)/)
  assert.match(access, /a\.unit_id is null or a\.unit_id = p_unit_id/)
  assert.doesNotMatch(access, /^\s*p\.user_id = private\.current_bower_user_id\(\)/m)
})

test("operational service access does not retain a company-creator bypass", () => {
  for (const name of [
    "private.can_access_property_service(p_property_id uuid, p_unit_id uuid, p_services text[])",
    "private.can_manage_property(target_property_id uuid)",
    "private.can_manage_property_service(p_property_id uuid, p_unit_id uuid, p_services text[])",
  ]) {
    const source = functionSource(name)
    assert.match(source, /p\.company_id is null and p\.user_id = private\.current_bower_user_id\(\)/)
    assert.doesNotMatch(source, /^\s*p\.user_id = private\.current_bower_user_id\(\)/m)
  }
})

test("unit structure and service operations use separate capability predicates", () => {
  assert.match(migration, /private\.can_manage_property_workspace\(target_property_id\)/)
  assert.match(migration, /private\.can_manage_property_unit\(property_id, id\)/)
  assert.match(migration, /private\.can_create_property_units\(target_property_id\)/)
  assert.match(migration, /property_units_delete_access[\s\S]*?private\.can_manage_property_workspace\(property_id\)/)
})
