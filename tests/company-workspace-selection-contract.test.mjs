import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const [auth, route, nav] = await Promise.all([
  readFile(join(here, "../lib/company/auth.ts"), "utf8"),
  readFile(join(here, "../app/api/company/active/route.ts"), "utf8"),
  readFile(join(here, "../components/company/company-nav.tsx"), "utf8"),
])

test("company membership resolution honours a validated active-workspace selection", () => {
  assert.match(auth, /cookies\(\)/)
  assert.match(auth, /bower-active-company-id/)
  assert.match(auth, /loadMembership\(supabase, userId, selectedCompany\.id\)/)
})

test("active workspace endpoint only stores company IDs the user can access", () => {
  assert.match(route, /listCompanyContexts/)
  assert.match(route, /loadMembership\(supabase, userId, companyId\)/)
  assert.match(route, /httpOnly: true/)
  assert.match(route, /sameSite: "lax"/)
  assert.match(route, /maxAge: COOKIE_MAX_AGE/)
})

test("company navigation lets members switch between their accessible workspaces", () => {
  assert.match(nav, /\/api\/company\/active/)
  assert.match(nav, /Active company workspace/)
  assert.match(nav, /router\.refresh\(\)/)
})


test("client company directory imports only the pure member utility, not server loaders", async () => {
  const [client, directory, auth, utility] = await Promise.all([
    readFile(join(here, "../components/company/company-directory.tsx"), "utf8"),
    readFile(join(here, "../lib/company/directory.ts"), "utf8"),
    readFile(join(here, "../lib/company/auth.ts"), "utf8"),
    readFile(join(here, "../lib/company/member-utils.ts"), "utf8"),
  ])
  assert.match(client, /@\/lib\/company\/member-utils/)
  assert.doesNotMatch(client, /@\/lib\/company\/directory/)
  assert.match(directory, /^import "server-only"/)
  assert.match(auth, /^import "server-only"/)
  assert.match(utility, /export function departmentsOf/)
  assert.doesNotMatch(utility, /next\/headers|supabase\/service/)
})
