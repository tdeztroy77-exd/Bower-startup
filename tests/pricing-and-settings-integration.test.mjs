import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8")
const exists = (relative) => fs.existsSync(path.join(root, relative))

test("pricing has a KES 1,190 Starter plan and a KES 2,490 Pro plan", async () => {
  const pricing = await import("../lib/pricing.ts")
  assert.equal(pricing.PLANS.length, 2)
  const starter = pricing.PLANS.find((plan) => plan.code === "starter")
  const pro = pricing.PLANS.find((plan) => plan.code === "pro")
  assert.ok(starter && pro)
  assert.equal(starter.price, 1190)
  assert.equal(pro.price, 2490)
  assert.equal(starter.max_properties, 5)
  assert.equal(starter.max_tenants, 30)
  assert.equal(pro.max_properties, null)
  assert.equal(pro.max_tenants, null)
  assert.ok(pro.features.some((feature) => /AI/i.test(feature)))
  assert.equal(pricing.isPlanCode("starter"), true)
  assert.equal(pricing.isPlanCode("pro"), true)
  assert.equal(pricing.isPlanCode("agency"), false)
})

test("checkout routes accept both plans and use the selected plan code", () => {
  const mpesa = read("app/api/subscription/checkout/route.ts")
  assert.match(mpesa, /isPlanCode\(plan\)/)
  assert.match(mpesa, /accountReference: `SUB-\$\{plan\.toUpperCase\(\)\}`/)
  assert.doesNotMatch(mpesa, /plan !== "pro"/)
})

test("billing UI lists both plans", () => {
  const billing = read("app/dashboard/billing/page.tsx")
  const pricingPage = read("app/(marketing)/pricing/page.tsx")
  assert.match(billing, /getPlan\(status\?\.plan\)/)
  assert.match(billing, /PLANS\.map/)
  assert.match(pricingPage, /PLANS\.map/)
})

test("pricing and automation migrations exist and are registered", () => {
  for (const file of [
    "supabase-setup/105-multi-plan-pricing.sql",
    "supabase-setup/106-automations-runtime.sql",
    "supabase-setup/107-maintenance-space-and-type.sql",
  ]) {
    assert.equal(exists(file), true, `${file} missing`)
  }
  const system = read("lib/system.ts")
  assert.match(system, /p_2026_12_016.*105-multi-plan-pricing\.sql/)
  assert.match(system, /p_2026_12_017.*106-automations-runtime\.sql/)
  assert.match(system, /p_2026_12_018.*107-maintenance-space-and-type\.sql/)
  const migration = read("supabase-setup/105-multi-plan-pricing.sql")
  assert.match(migration, /'starter'.*1190.*5, 30, 2/s)
  assert.match(migration, /'pro'.*2490.*null, null, 10/s)
  const runs = read("supabase-setup/106-automations-runtime.sql")
  assert.match(runs, /create table if not exists public\.automation_runs/)
  assert.match(runs, /enable row level security/)
})

test("automations run from real workflows and respect the workspace switch", () => {
  const runner = read("lib/automations/runner.ts")
  assert.match(runner, /automations_enabled === "off"/)
  assert.match(runner, /from\("notifications"\)\.insert/)
  assert.match(runner, /from\("automation_runs"\)\.insert/)
  for (const file of [
    "app/api/maintenance/route.ts",
    "app/api/maintenance/[id]/route.ts",
    "app/api/payments/route.ts",
    "app/api/tenants/route.ts",
  ]) {
    assert.match(read(file), /runAutomations\(/, `${file} does not call runAutomations`)
  }
  assert.match(read("app/api/maintenance/route.ts"), /"maintenance\.created"/)
  assert.match(read("app/api/maintenance/[id]/route.ts"), /"maintenance\.status_changed"/)
  assert.match(read("app/api/payments/route.ts"), /"payment\.received"/)
  assert.match(read("app/api/tenants/route.ts"), /"tenant\.created"/)

  const triggers = read("lib/automations/triggers.ts")
  assert.doesNotMatch(triggers, /supabase/)
  const manager = read("components/settings/automations-manager.tsx")
  assert.match(manager, /from "@\/lib\/automations\/triggers"/)
  assert.match(manager, /AUTOMATION_TRIGGERS\.map/)
  const api = read("app/api/automations/route.ts")
  assert.match(api, /allowedTriggers\.has\(body\.trigger_event\)/)
})

test("spaces, task types and work schedules are used in the maintenance workflow", () => {
  const route = read("app/api/maintenance/route.ts")
  const detail = read("app/api/maintenance/[id]/route.ts")
  const form = read("components/maintenance-form.tsx")
  assert.match(route, /"space_id"/)
  assert.match(route, /"task_type_id"/)
  assert.match(detail, /"space_id"/)
  assert.match(detail, /"task_type_id"/)
  assert.match(form, /\/api\/spaces/)
  assert.match(form, /\/api\/task-types/)
  assert.match(form, /\/api\/work-schedules/)
  assert.match(form, /space_id: formData\.space_id \|\| null/)
  assert.match(form, /task_type_id: formData\.task_type_id \|\| null/)
})

test("time tracking settings affect recorded entries", () => {
  const route = read("app/api/time-entries/route.ts")
  assert.match(route, /prefs\.time_tracking_enabled === "off"/)
  assert.match(route, /prefs\.time_tracking_rounding/)
  assert.match(route, /Math\.round\(duration_minutes \/ rounding\) \* rounding/)
})

test("account seed script drives the app APIs as a signed-in user", () => {
  const script = read("scripts/seed-account.mjs")
  assert.match(script, /accounts:signInWithPassword/)
  assert.match(script, /\/api\/auth\/session/)
  assert.match(script, /\/api\/properties/)
  assert.match(script, /\/api\/tenants/)
  assert.match(script, /\/api\/payments/)
  assert.match(script, /\/api\/maintenance/)
  assert.match(script, /\/api\/expenses/)
  assert.match(script, /\/api\/automations/)
  assert.match(script, /SEED_EMAIL/)
  const pkg = JSON.parse(read("package.json"))
  assert.equal(pkg.scripts["seed:account"], "node scripts/seed-account.mjs")
})
