import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8")

const identity = read("../supabase-setup/63-tenant-identity-and-households.sql")
const followups = read("../supabase-setup/64-tenant-identity-followups.sql")
const history = read("../supabase-setup/65-tenant-emergency-contact-history.sql")
const atomic = read("../supabase-setup/66-household-primary-leaseholder-atomic.sql")
const integrity = read("../supabase-setup/68-tenant-household-workspace-integrity.sql")
const contactPrimary = read("../supabase-setup/67-tenant-contact-primary-workflow.sql")
const hardening = read("../supabase-setup/69-tenant-household-permission-and-concurrency-hardening.sql")
const overview = read("../app/dashboard/tenants/[id]/page.tsx")
const personal = read("../app/dashboard/tenants/[id]/personal/page.tsx")
const household = read("../app/dashboard/tenants/households/[id]/page.tsx")
const householdRegister = read("../app/dashboard/tenants/households/page.tsx")
const householdApi = read("../app/api/tenants/households/[id]/route.ts")
const householdMembersApi = read("../app/api/tenants/households/[id]/members/route.ts")
const householdMemberApi = read("../app/api/tenants/households/[id]/members/[memberId]/route.ts")
const api = read("../app/api/tenants/[id]/route.ts")
const dashboardLayout = read("../app/dashboard/layout.tsx")

test("tenant identity schema preserves individual and organisation records", () => {
  assert.match(identity, /tenant_type text not null default 'individual'/)
  assert.match(identity, /tenant_contacts/)
  assert.match(identity, /tenant_addresses/)
  assert.match(identity, /tenant_identifiers/)
  assert.match(identity, /tenant_emergency_contacts/)
})


test("initial tenant workspace policies are least-privilege from the first migration", () => {
  assert.match(identity, /workspace_select/)
  assert.match(identity, /workspace_insert/)
  assert.match(identity, /workspace_update/)
  assert.match(identity, /is_company_admin\(company_id, private\.current_bower_user_id\(\)\)/)
  assert.doesNotMatch(identity, /is_company_member/)
  assert.doesNotMatch(identity, /for all to authenticated/i)
})

test("household schema models leaseholders, co-tenants and occupancy history", () => {
  assert.match(identity, /primary_leaseholder/)
  assert.match(identity, /co_tenant/)
  assert.match(identity, /occupancy_start/)
  assert.match(identity, /occupancy_end/)
  assert.match(followups, /household_members_one_primary_leaseholder_idx/)
  assert.match(atomic, /set_household_primary_leaseholder/)
  assert.match(followups, /household_members_one_primary_leaseholder_idx/)
  assert.match(hardening, /current primary leaseholder must be moved out before another can be approved/)
  assert.doesNotMatch(hardening, /household_members_one_active_primary_per_household_idx/)
  assert.match(hardening, /perform pg_advisory_xact_lock|for update/)
})

test("workspace hardening enforces property-scoped tenant permissions", () => {
  assert.match(hardening, /is_company_member\(v_parent_company_id, private\.current_bower_user_id\(\)\)/)
  assert.match(hardening, /is_company_admin\(company_id, private\.current_bower_user_id\(\)\)/)
  assert.match(hardening, /workspace_insert/)
  assert.match(hardening, /workspace_update/)
  assert.match(hardening, /cannot be reassigned/)
  assert.match(hardening, /Primary tenant and household must belong to the same property/)
  assert.match(hardening, /revoke all on function public\.enforce_tenant_workspace_relationship\(\) from public, anon, authenticated, service_role/)
  assert.doesNotMatch(hardening, /grant execute on function public\.enforce_tenant_workspace_relationship\(\) to authenticated/)
  assert.match(hardening, /Linked tenant identity must belong to the household property/)
  assert.match(hardening, /Household property cannot change while linked tenant identities belong to another property/)
})


test("tenant migrations resolve Firebase users through the Bower identity bridge", () => {
  for (const migration of [identity, followups, history, atomic, integrity, hardening, contactPrimary]) {
    assert.doesNotMatch(migration, /auth\.uid\(\)|auth\.role\(\)/)
  }
  assert.match(hardening, /auth\.jwt\(\) ->> 'role'/)
})


test("tenant and household history cannot be hard-deleted through workspace RLS", () => {
  assert.match(hardening, /drop policy if exists "Users can delete their own tenants"/)
  assert.match(hardening, /drop policy if exists tenants_delete_property_service/)
  assert.match(hardening, /tenant_contacts_workspace_delete/)
  assert.match(hardening, /using \(public\.can_manage_tenant_identity\(tenant_id\)\)/)
  assert.equal((hardening.match(/for delete to authenticated/g) || []).length, 1)
  assert.doesNotMatch(hardening, /create policy %I on public\.%I for delete/)
})

test("primary contact operations serialize by tenant and retain emergency history", () => {
  assert.match(hardening, /pg_advisory_xact_lock/)
  assert.match(hardening, /set_tenant_contact_primary/)
  assert.match(hardening, /set_tenant_emergency_contact_primary/)
  assert.match(hardening, /end_tenant_emergency_contact/)
  assert.match(personal, /kind: "emergency-end"/)
  assert.match(read("../app/api/tenants/[id]/personal-data/route.ts"), /end_tenant_emergency_contact/)
  assert.match(history, /ended_at/)
})

test("tenant overview defers secondary tools without skeleton or blur placeholders", () => {
  assert.match(overview, /IntersectionObserver/)
  assert.match(overview, /loading: \(\) => null/)
  assert.doesNotMatch(overview, /Skeleton|animate-pulse|backdrop-blur/)
  assert.doesNotMatch(dashboardLayout, /backdrop-blur/)
})

test("tenant and household controls follow property and service scopes", () => {
  assert.match(hardening, /can_manage_tenant_identity/)
  assert.match(hardening, /can_manage_tenant_household/)
  assert.match(hardening, /can_manage_tenant_property/)
  assert.match(hardening, /can_access_property_service/)
  assert.match(hardening, /can_manage_property_service/)
  assert.match(hardening, /is_company_admin\(t\.company_id, private\.current_bower_user_id\(\)\)/)
  assert.match(hardening, /is_company_admin\(h\.company_id, private\.current_bower_user_id\(\)\)/)
  assert.match(hardening, /company_role\(t\.company_id, private\.current_bower_user_id\(\)\)[\s\S]*in \('admin','manager','agent','viewer'\)/)
  assert.match(hardening, /company_role\(t\.company_id, private\.current_bower_user_id\(\)\) = 'accountant'/)
  assert.match(hardening, /company_role\(h\.company_id, private\.current_bower_user_id\(\)\)[\s\S]*in \('admin','manager','agent','viewer'\)/)
  assert.match(household, /fetch\(`\/api\/tenants\/households\//)
  assert.match(householdRegister, /fetch\("\/api\/tenants\/households"/)
  assert.match(householdApi, /canManageHousehold/)
  assert.match(householdApi, /canManageProperty/)
  assert.match(householdMembersApi, /canManageHousehold/)
  assert.match(personal, /personal-data/)
  assert.match(read("../app/api/tenants/[id]/personal-data/route.ts"), /can_manage_tenant_identity/)
  assert.match(personal, /fieldset disabled=\{!canManage\}/)
})

test("moving a household member out preserves the original approval audit", () => {
  assert.match(householdMemberApi, /if \(status === "approved"\) \{[\s\S]*update\.approved_by = userId/)
  assert.match(householdMemberApi, /if \(status === "moved_out"\) update\.occupancy_end/)
  assert.match(householdMemberApi, /set_household_primary_leaseholder/)
})

test("household editor stays within its existing workspace", () => {
  assert.match(householdApi, /property\.company_id !== current\.company_id/)
  assert.match(householdMembersApi, /tenant\.company_id !== household\.company_id/)
  assert.match(householdMembersApi, /tenant\.property_id !== household\.property_id/)
  assert.match(household, /dashboard\/tenants\/\$\{member\.tenant_id\}/)
})

test("tenant deletion endpoint archives former tenants instead of cascading deletion", () => {
  const deleteHandler = api.slice(api.indexOf("export const DELETE"))
  assert.match(deleteHandler, /\.update\(\{ archived_at: now/)
  assert.match(deleteHandler, /\.eq\("status", "inactive"\)/)
  assert.doesNotMatch(deleteHandler, /\.delete\(/)
})

test("tenant SECURITY DEFINER trigger function uses a pinned search path and is not directly executable", () => {
  const triggerFunction = hardening.slice(
    hardening.indexOf("create or replace function public.enforce_tenant_workspace_relationship"),
    hardening.indexOf("$$;", hardening.indexOf("create or replace function public.enforce_tenant_workspace_relationship")) + 3,
  )
  assert.match(triggerFunction, /security definer/i)
  assert.match(triggerFunction, /set search_path = pg_catalog/i)
  assert.ok(hardening.includes("revoke all on function public.enforce_tenant_workspace_relationship() from public, anon, authenticated, service_role;"))
  assert.ok(!hardening.includes("grant execute on function public.enforce_tenant_workspace_relationship() to authenticated;"))
})
