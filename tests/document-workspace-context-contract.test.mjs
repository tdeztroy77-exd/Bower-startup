import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const source = await readFile(join(here, "../lib/documents/workspace-context.ts"), "utf8")

test("document workspace resolution is server-only and uses canonical membership", () => {
  assert.match(source, /^import "server-only"/)
  assert.match(source, /from "next\/headers"/)
  assert.match(source, /workspace_memberships/)
  assert.match(source, /status", "active"/)
  assert.match(source, /accepted_at/)
  assert.match(source, /resolveDocumentWorkspace/)
  assert.match(source, /resolveDocumentWorkspaceForDocument/)
  assert.match(source, /from\("documents"\)/)
  assert.match(source, /is\("deleted_at", null\)/)
})

test("personal and selected company workspace scopes are resolved separately", () => {
  assert.match(source, /bower-active-company-id/)
  assert.match(source, /workspace_type", "company"/)
  assert.match(source, /workspace_type", "personal"/)
  assert.match(source, /owner_user_id/)
})

test("invalid or unauthorized workspace selection fails closed", () => {
  assert.match(source, /Invalid workspace identifier/)
  assert.match(source, /You are not an active member of this workspace/)
  assert.match(source, /You cannot access another user's personal workspace/)
  assert.doesNotMatch(source, /createServiceClient/)
})
