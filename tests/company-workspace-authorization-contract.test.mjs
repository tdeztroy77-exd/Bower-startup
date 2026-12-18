import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const read = (path) => readFile(join(here, path), "utf8")
const [contexts, invitations, members, permissions] = await Promise.all([
  read("../app/api/company/contexts/route.ts"),
  read("../app/api/company/invitations/route.ts"),
  read("../app/api/company/members/[memberId]/route.ts"),
  read("../lib/company/permissions.ts"),
])

test("company context directory is sourced from active canonical memberships", () => {
  assert.match(contexts, /list_active_workspace_members/)
  assert.match(contexts, /activeMemberships/)
  assert.match(contexts, /roles\.get\(profile\.user_id\)/)
  assert.doesNotMatch(contexts, /\.eq\("status", "active"\)[\s\S]*?\.not\("accepted_at"/)
})

test("only the company owner can invite or grant administrator access", () => {
  assert.match(invitations, /role === "admin" && !member\.is_owner/)
  assert.match(members, /parsed\.data\.role === "admin" && !member\.is_owner/)
  assert.match(members, /Only the company owner can grant administrator access/)
})

test("managers cannot modify or remove administrator memberships", () => {
  assert.match(members, /target\.role === "admin" && !member\.is_owner/)
  assert.match(permissions, /target\.role === "admin" && !actor\.is_owner/)
})
