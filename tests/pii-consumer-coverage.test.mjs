import test from "node:test"
import assert from "node:assert/strict"
import { readdir, readFile } from "node:fs/promises"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const repoRoot = fileURLToPath(new URL("../", import.meta.url))
const roots = [join(repoRoot, "app"), join(repoRoot, "components")]
const apiRoot = join(repoRoot, "app", "api")
const piiTables = [
  { table: "tenants", fields: "full_name|first_name|last_name|email|phone|national_id" },
  { table: "user_profiles", fields: "full_name|phone" },
  { table: "documents", fields: "name" },
  { table: "c2b_transactions", fields: "msisdn|first_name|middle_name|last_name" },
  { table: "mpesa_transactions", fields: "phone" },
  { table: "notes", fields: "title|content" },
  { table: "maintenance_requests", fields: "title|description|contractor_name|contractor_phone|notes|responsibility_note" },
  { table: "sms_messages", fields: "phone|body|error" },
]

async function filesUnder(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) files.push(...await filesUnder(path))
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(path)
  }
  return files
}

function hasSensitiveProjection(source, table, fields) {
  const field = new RegExp(fields, "i")
  const direct = new RegExp(
    "\\.from\\(\"" + table + "\"\\)\\s*\\.select\\(([^)]*)\\)",
    "g",
  )
  for (const match of source.matchAll(direct)) {
    const projection = match[1] || ""
    if (projection.includes("*") || field.test(projection)) return true
    if (table === "tenants" && projection.includes("TENANT_SELECT") && field.test(source)) return true
  }
  const relation = new RegExp("\\b" + table + "\\s*\\(([^)]*)\\)", "gi")
  for (const match of source.matchAll(relation)) {
    if (match[1] && (match[1].includes("*") || field.test(match[1]))) return true
  }
  return false
}

test("API routes decrypt every selected protected PII projection", async () => {
  const routes = (await Promise.all(roots.map(filesUnder))).flat()
  const failures = []
  for (const path of routes) {
    const source = await readFile(path, "utf8")
    for (const rule of piiTables) {
      if (!hasSensitiveProjection(source, rule.table, rule.fields)) continue
      const guard = new RegExp("decryptRow\\(\"" + rule.table + "\"\\s*,|decryptField\\(")
      if (!guard.test(source)) failures.push(relative(repoRoot, path) + " selects protected " + rule.table + " data without decrypting it")
    }
  }
  assert.deepEqual(failures, [], failures.join("\n"))
})

test("all writes to PII-bearing tables pass through encryptRow", async () => {
  const routes = await filesUnder(apiRoot)
  const failures = []
  for (const path of routes) {
    const source = await readFile(path, "utf8")
    for (const rule of piiTables) {
      const write = new RegExp(
        "\\.from\\(\"" + rule.table + "\"\\)(?:(?!\\.from\\().){0,400}?\\.(?:insert|update|upsert)\\(",
        "i",
      )
      if (write.test(source) && !new RegExp("encryptRow\\(\"" + rule.table + "\"").test(source)) {
        failures.push(relative(apiRoot, path) + " writes " + rule.table + " without encryptRow")
      }
    }
  }
  assert.deepEqual(failures, [], failures.join("\n"))
})
