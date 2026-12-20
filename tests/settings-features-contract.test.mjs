import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, existsSync } from "node:fs"
import { resolve } from "node:path"

const root = resolve(import.meta.dirname, "..")
const read = (path) => readFileSync(resolve(root, path), "utf8")
const exists = (path) => existsSync(resolve(root, path))

test("settings feature API routes exist", () => {
  for (const path of [
    "app/api/spaces/route.ts",
    "app/api/spaces/[id]/route.ts",
    "app/api/task-types/route.ts",
    "app/api/task-types/[id]/route.ts",
    "app/api/chat-messages/route.ts",
    "app/api/chat-messages/[id]/route.ts",
    "app/api/connections/route.ts",
    "app/api/connections/google/route.ts",
    "app/api/connections/google/callback/route.ts",
    "app/api/connections/google/disconnect/route.ts",
  ]) {
    assert.equal(exists(path), true, path)
  }
})

test("settings feature managers are wired into the settings page", () => {
  const page = read("app/dashboard/settings/page.tsx")
  for (const name of ["SpacesManager", "TaskTypesManager", "ChatManager"]) {
    assert.match(page, new RegExp(`import\\s+\\{\\s*${name}\\s*\\}`), name)
  }
  for (const section of ["features-spaces", "features-task-types", "my-chat"]) {
    assert.match(page, new RegExp(`section === "${section}"`), section)
  }
})

test("chat messages storage migration exists with RLS", () => {
  const sql = read("supabase-setup/93-chat-messages.sql")
  assert.match(sql, /create table if not exists public\.chat_messages/)
  assert.match(sql, /enable row level security/)
  assert.match(sql, /chat_messages_select_own/)
})

test("oauth connections migration exists with RLS", () => {
  const sql = read("supabase-setup/94-oauth-connections.sql")
  assert.match(sql, /create table if not exists public\.oauth_connections/)
  assert.match(sql, /enable row level security/)
  assert.match(sql, /oauth_connections_select_own/)
})

test("preset avatars are raster files and routed through the upload route", () => {
  for (let i = 1; i <= 6; i++) {
    assert.equal(exists(`public/avatars/presets/${i}.png`), true, `${i}.png`)
  }
  const sheet = read("components/profile/profile-sheet.tsx")
  assert.match(sheet, /\/api\/profile\/avatar/)
})
