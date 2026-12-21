#!/usr/bin/env node
/**
 * Populate a real Bower account with realistic sample data.
 *
 * This script behaves like a normal signed-in user:
 *   1. signs in with email + password through Firebase Auth,
 *   2. exchanges the Firebase ID token for the Bower session cookie,
 *   3. calls the public app APIs (the same ones the UI calls) to create
 *      properties, units, tenants, payments, expenses, maintenance, notes,
 *      automations, spaces, task types, work schedules and time entries.
 *
 * It writes real rows through the app, so every row goes through the same
 * validation, encryption and audit rules as manual entry. Nothing is inserted
 * directly into the database.
 *
 * Usage:
 *   SEED_EMAIL="you@example.com" SEED_PASSWORD="..." node scripts/seed-account.mjs
 *
 * Optional:
 *   SEED_BASE_URL="http://127.0.0.1:3000"   (default)
 *   SEED_FIREBASE_API_KEY="..."             (default: read from .env.local)
 *   SEED_RESET="1"                          (add a second set even if names exist)
 *
 * Safe to run more than once: properties and tenants are matched by name and
 * reused instead of duplicated.
 */

import fs from "node:fs"
import path from "node:path"

const root = process.cwd()
const baseUrl = (process.env.SEED_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "")
const email = process.env.SEED_EMAIL
const password = process.env.SEED_PASSWORD

function readEnvLocal() {
  const file = path.join(root, ".env.local")
  const out = {}
  if (!fs.existsSync(file)) return out
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const i = line.indexOf("=")
    if (i <= 0) continue
    const key = line.slice(0, i).trim()
    out[key] = line.slice(i + 1).trim().replace(/^"|"$/g, "")
  }
  return out
}

const localEnv = readEnvLocal()
const firebaseApiKey = process.env.SEED_FIREBASE_API_KEY || localEnv.NEXT_PUBLIC_FIREBASE_API_KEY

if (!email || !password) {
  console.error("Set SEED_EMAIL and SEED_PASSWORD, e.g.")
  console.error('  SEED_EMAIL="you@example.com" SEED_PASSWORD="..." node scripts/seed-account.mjs')
  process.exit(1)
}
if (!firebaseApiKey) {
  console.error("Firebase API key is not set. Add NEXT_PUBLIC_FIREBASE_API_KEY to .env.local or set SEED_FIREBASE_API_KEY.")
  process.exit(1)
}

let cookie = ""
let created = 0
let reused = 0
let failed = 0

function today(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000)
  return d.toISOString().slice(0, 10)
}

function monthDate(day) {
  const d = new Date()
  const value = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), day))
  return value.toISOString().slice(0, 10)
}

async function api(method, route, body) {
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      "content-type": "application/json",
      origin: baseUrl,
      ...(cookie ? { cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let data
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  if (!res.ok) {
    const message = data && typeof data === "object" ? data.error || JSON.stringify(data) : String(data || res.statusText)
    const err = new Error(`${method} ${route} -> ${res.status}: ${message}`)
    err.status = res.status
    throw err
  }
  return data
}

/** Some APIs wrap lists as { data: [...] }, some as { properties: [...] }, some are bare arrays. */
function listOf(data, ...keys) {
  if (Array.isArray(data)) return data
  if (!data || typeof data !== "object") return []
  if (Array.isArray(data.data)) return data.data
  for (const key of keys) {
    if (Array.isArray(data[key])) return data[key]
  }
  return []
}

async function step(label, fn) {
  try {
    const value = await fn()
    console.log(`  ok   ${label}`)
    return value
  } catch (error) {
    failed += 1
    console.log(`  skip ${label} (${error.message})`)
    return null
  }
}

async function signIn() {
  console.log(`Signing in to ${baseUrl} as ${email} ...`)
  const authUrl = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(firebaseApiKey)}`
  const authRes = await fetch(authUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  })
  const authData = await authRes.json().catch(() => ({}))
  if (!authRes.ok || !authData.idToken) {
    const message = authData?.error?.message || `status ${authRes.status}`
    throw new Error(`Firebase sign-in failed: ${message}`)
  }

  const sessionRes = await fetch(`${baseUrl}/api/auth/session`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseUrl },
    body: JSON.stringify({ idToken: authData.idToken }),
  })
  const sessionData = await sessionRes.json().catch(() => ({}))
  if (!sessionRes.ok) {
    throw new Error(`Session exchange failed: ${sessionData?.error || sessionRes.status}`)
  }
  const setCookie = sessionRes.headers.getSetCookie ? sessionRes.headers.getSetCookie() : [sessionRes.headers.get("set-cookie")].filter(Boolean)
  const pairs = setCookie.map((header) => String(header).split(";")[0]).filter(Boolean)
  const sessionPair = pairs.find((pair) => pair.startsWith("bower_id_token=") || pair.startsWith("__Host-bower_id_token="))
  if (!sessionPair) throw new Error("The session endpoint did not return a session cookie")
  cookie = sessionPair
  console.log("Signed in.")
}

async function main() {
  await signIn()

  // ── Workspace setup: spaces, task types, work schedules, teams ─────────
  console.log("Workspace settings...")
  const spaceNames = ["Kilimani Court", "Westlands Suites", "Syokimau Villas"]
  const spaces = []
  for (const name of spaceNames) {
    const existing = listOf(await api("GET", "/api/spaces"), "spaces").find((row) => row.name === name)
    if (existing) {
      spaces.push(existing)
      reused += 1
      continue
    }
    const createdSpace = await step(`space ${name}`, () => api("POST", "/api/spaces", { name, description: `Operations for ${name}` }))
    if (createdSpace?.space) {
      spaces.push(createdSpace.space)
      created += 1
    }
  }

  const taskTypeNames = ["Plumbing", "Electrical", "Painting", "General repair", "Inspection"]
  const taskTypes = []
  for (const name of taskTypeNames) {
    const existing = listOf(await api("GET", "/api/task-types"), "task_types").find((row) => row.name === name)
    if (existing) {
      taskTypes.push(existing)
      reused += 1
      continue
    }
    const createdType = await step(`task type ${name}`, () => api("POST", "/api/task-types", { name }))
    if (createdType?.task_type) {
      taskTypes.push(createdType.task_type)
      created += 1
    }
  }

  const existingSchedules = listOf(await api("GET", "/api/work-schedules"), "schedules")
  if (existingSchedules.some((row) => row.name === "Standard week")) {
    reused += 1
  } else {
    const schedule = await step("work schedule Standard week", () =>
      api("POST", "/api/work-schedules", {
        name: "Standard week",
        days: ["mon", "tue", "wed", "thu", "fri"],
        start_time: "08:00",
        end_time: "17:00",
        timezone: "Africa/Nairobi",
      }),
    )
    if (schedule?.schedule) created += 1
  }

  const existingAutomations = listOf(await api("GET", "/api/automations"), "automations")
  if (existingAutomations.some((row) => row.name === "Tell me about urgent maintenance")) {
    reused += 1
  } else {
    const automation = await step("automation urgent maintenance", () =>
      api("POST", "/api/automations", {
        name: "Tell me about urgent maintenance",
        trigger_event: "maintenance.created",
        action_type: "notify",
        config: { message: "A new maintenance request was logged. Check the queue." },
      }),
    )
    if (automation?.automation) created += 1
  }

  if (existingAutomations.some((row) => row.name === "Receipt confirmed for rent payment")) {
    reused += 1
  } else {
    const automation = await step("automation rent payment", () =>
      api("POST", "/api/automations", {
        name: "Receipt confirmed for rent payment",
        trigger_event: "payment.received",
        action_type: "notify",
        config: { message: "A rent payment was marked paid." },
      }),
    )
    if (automation?.automation) created += 1
  }

  // ── Properties + units ────────────────────────────────────────────────
  console.log("Properties and units...")
  const propertySeeds = [
    {
      name: "Riverside Apartments",
      address: "Argwings Kodhek Road, Kilimani",
      city: "Nairobi",
      county: "Nairobi County",
      type: "apartment",
      rent_amount: 45000,
      deposit_amount: 45000,
      bedrooms: 2,
      bathrooms: 2,
      description: "Two-bedroom apartments near Yaya Centre with borehole water and backup power.",
      units: [
        { unit_code: "A1", name: "Block A · 1", bedrooms: 2, bathrooms: 2, rent_amount: 45000, deposit_amount: 45000, status: "occupied" },
        { unit_code: "A2", name: "Block A · 2", bedrooms: 2, bathrooms: 2, rent_amount: 45000, deposit_amount: 45000, status: "vacant" },
        { unit_code: "B1", name: "Block B · 1", bedrooms: 2, bathrooms: 2, rent_amount: 48000, deposit_amount: 48000, status: "vacant" },
      ],
    },
    {
      name: "Parklands Court",
      address: "3rd Parklands Avenue",
      city: "Nairobi",
      county: "Nairobi County",
      type: "apartment",
      rent_amount: 65000,
      deposit_amount: 65000,
      bedrooms: 3,
      bathrooms: 2,
      description: "Three-bedroom family units with parking and a shared garden.",
      units: [
        { unit_code: "P1", name: "Ground floor", bedrooms: 3, bathrooms: 2, rent_amount: 65000, deposit_amount: 65000, status: "occupied" },
        { unit_code: "P2", name: "First floor", bedrooms: 3, bathrooms: 2, rent_amount: 65000, deposit_amount: 65000, status: "vacant" },
      ],
    },
    {
      name: "Mombasa Road Warehouse",
      address: "Off Mombasa Road, Syokimau",
      city: "Machakos",
      county: "Machakos County",
      type: "commercial",
      rent_amount: 120000,
      deposit_amount: 240000,
      description: "Warehouse and loading yard with 24-hour security.",
      units: [
        { unit_code: "W1", name: "Warehouse 1", rent_amount: 120000, deposit_amount: 240000, status: "occupied" },
      ],
    },
  ]

  const existingProperties = listOf(await api("GET", "/api/properties"), "properties")
  const properties = []
  for (const seed of propertySeeds) {
    let property = existingProperties.find((row) => row.name === seed.name)
    if (property) {
      reused += 1
    } else {
      const { units: _units, ...fields } = seed
      const res = await step(`property ${seed.name}`, () => api("POST", "/api/properties", { ...fields, status: "available" }))
      property = res?.property || res?.data || res
      if (property?.id) created += 1
    }
    if (!property?.id) continue

    const existingUnits = listOf(await api("GET", `/api/properties/${property.id}/units`), "units")
    const unitRows = []
    for (const unit of seed.units || []) {
      let unitRow = existingUnits.find((row) => row.unit_code === unit.unit_code)
      if (unitRow) {
        reused += 1
      } else {
        const unitRes = await step(`unit ${seed.name} ${unit.unit_code}`, () => api("POST", `/api/properties/${property.id}/units`, unit))
        unitRow = unitRes?.unit || unitRes?.data || unitRes
        if (unitRow?.id) created += 1
      }
      if (unitRow?.id) unitRows.push(unitRow)
    }
    properties.push({ ...property, units: unitRows })
  }

  // ── Tenants ───────────────────────────────────────────────────────────
  console.log("Tenants...")
  const tenantSeeds = [
    {
      full_name: "Wanjiku Mwangi",
      phone: "+254712345678",
      email: "wanjiku.mwangi@example.com",
      property: "Riverside Apartments",
      unit_code: "A1",
      monthly_rent: 45000,
      deposit_amount: 45000,
    },
    {
      full_name: "Brian Otieno",
      phone: "+254722123456",
      email: "brian.otieno@example.com",
      property: "Parklands Court",
      unit_code: "P1",
      monthly_rent: 65000,
      deposit_amount: 65000,
    },
    {
      full_name: "Amina Hassan",
      phone: "0720111222",
      email: null,
      property: "Mombasa Road Warehouse",
      unit_code: "W1",
      monthly_rent: 120000,
      deposit_amount: 240000,
    },
    {
      full_name: "Peter Kamau",
      phone: "0733555666",
      email: "peter.kamau@example.com",
      property: "Riverside Apartments",
      unit_code: null,
      monthly_rent: 42000,
      deposit_amount: 42000,
    },
  ]

  const existingTenants = listOf(await api("GET", "/api/tenants"), "tenants")
  const tenants = []
  for (const seed of tenantSeeds) {
    const existing = existingTenants.find((row) => row.full_name === seed.full_name)
    if (existing) {
      tenants.push({ ...existing, _seed: seed })
      reused += 1
      continue
    }
    const property = properties.find((row) => row.name === seed.property)
    if (!property) continue
    const unit = (property.units || []).find((row) => row.unit_code === seed.unit_code)
    const res = await step(`tenant ${seed.full_name}`, () =>
      api("POST", "/api/tenants", {
        full_name: seed.full_name,
        first_name: seed.full_name.split(" ")[0],
        last_name: seed.full_name.split(" ").slice(1).join(" "),
        phone: seed.phone,
        email: seed.email,
        property_id: property.id,
        unit_id: unit?.id || null,
        lease_start_date: monthDate(1),
        lease_end_date: today(300),
        monthly_rent: seed.monthly_rent,
        deposit_amount: seed.deposit_amount,
        status: "active",
        notes: `Seeded lease for ${seed.property}`,
      }),
    )
    const tenant = res?.tenant || res?.data || res
    if (tenant?.id) {
      created += 1
      tenants.push({ ...tenant, _seed: seed })
    }
  }

  // ── Rent payments ─────────────────────────────────────────────────────
  console.log("Rent payments...")
  const existingPayments = listOf(await api("GET", "/api/payments?limit=100"), "payments")
  for (const tenant of tenants) {
    const property = properties.find((row) => row.name === tenant._seed.property)
    if (!property) continue
    for (const offset of [0, -1, -2]) {
      const due = monthDate(5)
      const dueDate = (() => {
        const d = new Date()
        d.setUTCMonth(d.getUTCMonth() + offset)
        d.setUTCDate(5)
        return d.toISOString().slice(0, 10)
      })()
      const paid = offset < 0
      const reference = `SEED-${tenant._seed.full_name.split(" ")[0].toUpperCase()}-${dueDate.slice(0, 7)}`
      if (existingPayments.some((row) => row.reference_number === reference)) {
        reused += 1
        continue
      }
      const res = await step(`payment ${tenant.full_name} ${dueDate.slice(0, 7)}`, () =>
        api("POST", "/api/payments", {
          tenant_id: tenant.id,
          property_id: property.id,
          unit_id: tenant.unit_id || null,
          amount: tenant._seed.monthly_rent,
          due_date: dueDate,
          paid_date: paid ? dueDate : null,
          payment_date: paid ? dueDate : null,
          payment_method: paid ? "mpesa" : "cash",
          status: paid ? "paid" : "pending",
          reference_number: paid ? reference : null,
          notes: paid ? `Rent for ${dueDate.slice(0, 7)} paid via M-Pesa` : `Rent invoice for ${dueDate.slice(0, 7)}`,
        }),
      )
      if (res) created += 1
    }
    void due
  }

  // ── Expenses ──────────────────────────────────────────────────────────
  console.log("Expenses...")
  const existingExpenses = listOf(await api("GET", "/api/expenses"), "expenses")
  const expenseSeeds = [
    { property: "Riverside Apartments", category: "repairs", description: "Plumbing repair in Block A", amount: 8500, vendor: "Maji Fix Ltd" },
    { property: "Parklands Court", category: "utilities", description: "Common area electricity", amount: 6200, vendor: "Kenya Power" },
    { property: "Mombasa Road Warehouse", category: "security", description: "Monthly security services", amount: 18000, vendor: "Ulinzi Watch" },
    { property: "Riverside Apartments", category: "cleaning", description: "Compound cleaning and waste collection", amount: 4500, vendor: "Safi Services" },
  ]
  for (const seed of expenseSeeds) {
    const property = properties.find((row) => row.name === seed.property)
    if (existingExpenses.some((row) => row.description === seed.description)) {
      reused += 1
      continue
    }
    const res = await step(`expense ${seed.description}`, () =>
      api("POST", "/api/expenses", {
        property_id: property?.id || null,
        category: seed.category,
        amount: seed.amount,
        description: seed.description,
        expense_date: today(-3),
        vendor: seed.vendor,
        is_recurring: false,
      }),
    )
    if (res) created += 1
  }

  // ── Maintenance ───────────────────────────────────────────────────────
  console.log("Maintenance requests...")
  const existingMaintenance = listOf(await api("GET", "/api/maintenance"), "maintenance")
  const maintenanceSeeds = [
    {
      title: "Leaking kitchen tap",
      description: "The kitchen tap in A1 keeps dripping at night and the cabinet below is damp.",
      property: "Riverside Apartments",
      tenant: "Wanjiku Mwangi",
      category: "Plumbing",
      priority: "medium",
      status: "open",
      estimated_cost: 3500,
      contractor_name: "Maji Fix Ltd",
      contractor_phone: "+254700111222",
      space_name: "Kilimani Court",
      task_type: "Plumbing",
    },
    {
      title: "Faulty socket in living room",
      description: "Two sockets in the living room have no power after a power surge.",
      property: "Parklands Court",
      tenant: "Brian Otieno",
      category: "Electrical",
      priority: "high",
      status: "in_progress",
      estimated_cost: 5500,
      actual_cost: 4200,
      contractor_name: "Volt Electricals",
      contractor_phone: "+254711222333",
      space_name: "Westlands Suites",
      task_type: "Electrical",
    },
    {
      title: "Repaint corridor wall",
      description: "Corridor wall near the stairs has peeling paint and needs a fresh coat.",
      property: "Mombasa Road Warehouse",
      tenant: "Amina Hassan",
      category: "Painting",
      priority: "low",
      status: "open",
      estimated_cost: 12000,
      space_name: "Syokimau Villas",
      task_type: "Painting",
    },
  ]
  for (const seed of maintenanceSeeds) {
    if (existingMaintenance.some((row) => row.title === seed.title)) {
      reused += 1
      continue
    }
    const property = properties.find((row) => row.name === seed.property)
    const tenant = tenants.find((row) => row.full_name === seed.tenant)
    const space = spaces.find((row) => row.name === seed.space_name)
    const taskType = taskTypes.find((row) => row.name === seed.task_type)
    if (!property) continue
    const res = await step(`maintenance ${seed.title}`, () =>
      api("POST", "/api/maintenance", {
        property_id: property.id,
        tenant_id: tenant?.id || null,
        unit_id: tenant?.unit_id || null,
        space_id: space?.id || null,
        task_type_id: taskType?.id || null,
        title: seed.title,
        description: seed.description,
        category: seed.category.toLowerCase(),
        priority: seed.priority,
        status: seed.status,
        estimated_cost: seed.estimated_cost,
        actual_cost: seed.actual_cost || null,
        contractor_name: seed.contractor_name || null,
        contractor_phone: seed.contractor_phone || null,
        scheduled_date: today(2),
        notes: "Seeded work order",
      }),
    )
    if (res) created += 1
  }

  // ── Notes ─────────────────────────────────────────────────────────────
  console.log("Notes...")
  const existingNotes = listOf(await api("GET", "/api/notes"), "notes")
  const noteSeeds = [
    { title: "Quarterly inspection", content: "Inspect fire extinguishers and roof drains before the long rains.", category: "maintenance", priority: "high" },
    { title: "Renewal discussion", content: "Call Wanjiku in the first week of next month about renewing the lease.", category: "tenants", priority: "normal" },
    { title: "Meter readings", content: "Record water meter readings for all blocks on the 28th.", category: "general", priority: "normal" },
  ]
  for (const seed of noteSeeds) {
    if (existingNotes.some((row) => row.title === seed.title)) {
      reused += 1
      continue
    }
    const res = await step(`note ${seed.title}`, () => api("POST", "/api/notes", seed))
    if (res) created += 1
  }

  // ── Time entries ──────────────────────────────────────────────────────
  console.log("Time entries...")
  const existingEntries = listOf(await api("GET", "/api/time-entries"), "entries")
  const entrySeeds = [
    { description: "Site visit — Riverside Apartments", duration_minutes: 60 },
    { description: "Follow up with plumber on kitchen leak", duration_minutes: 30 },
    { description: "Monthly owner report review", duration_minutes: 45 },
  ]
  for (const seed of entrySeeds) {
    if (existingEntries.some((row) => row.description === seed.description)) {
      reused += 1
      continue
    }
    const res = await step(`time entry ${seed.description}`, () => api("POST", "/api/time-entries", seed))
    if (res) created += 1
  }

  // ── Team ──────────────────────────────────────────────────────────────
  const existingTeams = listOf(await api("GET", "/api/teams"), "teams")
  if (existingTeams.some((row) => row.name === "Property operations")) {
    reused += 1
  } else {
    const team = await step("team Property operations", () =>
      api("POST", "/api/teams", { name: "Property operations", description: "Leasing, rent collection and maintenance", member_ids: [] }),
    )
    if (team?.team) created += 1
  }

  console.log("")
  console.log(`Done. Created ${created} records, kept ${reused} existing records, skipped ${failed}.`)
  if (failed > 0) {
    console.log("Some steps were skipped. Apply pending migrations first (Settings > Backups or the migration runner), then run again.")
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
