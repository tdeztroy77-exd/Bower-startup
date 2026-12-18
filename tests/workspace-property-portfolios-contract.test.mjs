import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const migration = await readFile(join(here, "../supabase-setup/83-workspace-property-portfolios.sql"), "utf8")

test("portfolios are owned by a canonical personal or company workspace", () => {
  assert.match(migration, /create table if not exists public\.property_portfolios/)
  assert.match(migration, /workspace_id uuid not null references public\.workspaces\(id\)/)
  assert.match(migration, /assign_property_portfolio_workspace_before_write/)
  assert.match(migration, /private\.can_manage_workspace_properties\(v_workspace_id\)/)
  assert.match(migration, /Portfolio workspace identity is immutable/)
  assert.match(migration, /property_portfolios_workspace_name_uidx/)
})

test("portfolio authorization uses workspace membership, not company_id", () => {
  assert.match(migration, /property_portfolios_select_scoped[\s\S]*?private\.is_workspace_member\(workspace_id\)/)
  assert.match(migration, /property_portfolios_insert_scoped[\s\S]*?private\.can_manage_workspace_properties\(workspace_id\)/)
  assert.match(migration, /property_portfolios_update_scoped[\s\S]*?private\.can_manage_workspace_properties\(workspace_id\)/)
  assert.match(migration, /property_portfolios_delete_scoped[\s\S]*?private\.can_manage_workspace_properties\(workspace_id\)/)
  assert.doesNotMatch(migration, /public\.company_role\(company_id/)
  assert.doesNotMatch(migration, /public\.is_company_member\(company_id/)
})

test("portfolio membership never grants property access", () => {
  assert.match(migration, /public\.can_access_property\(property_id\)/)
  assert.match(migration, /private\.is_workspace_member\(p\.workspace_id\)/)
  assert.match(migration, /private\.can_manage_workspace_properties\(p\.workspace_id\)/)
  assert.match(migration, /A portfolio never[\s\S]*?grants access to a property/)
  assert.doesNotMatch(migration, /delete from public\.(properties|documents|tenants)/i)
})

test("portfolio tables are protected by RLS and have explicit grants", () => {
  assert.match(migration, /alter table public\.property_portfolios enable row level security/)
  assert.match(migration, /alter table public\.property_portfolio_properties enable row level security/)
  assert.match(migration, /revoke all on public\.property_portfolios, public\.property_portfolio_properties from public, anon/)
  assert.match(migration, /grant select, insert, update, delete on public\.property_portfolios to authenticated/)
})
