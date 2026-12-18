import test from "node:test"
import assert from "node:assert/strict"
import { readdir, readFile } from "node:fs/promises"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../app/api", import.meta.url))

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

const rules = [
  { table: "tenants", fields: "full_name|first_name|last_name|email|phone|national_id" },
  { table: "user_profiles", fields: "full_name|phone" },
  { table: "documents", fields: "name" },
  { table: "c2b_transactions", fields: "msisdn|first_name|middle_name|last_name" },
  { table: "mpesa_transactions", fields: "phone" },
  { table: "notes", fields: "title|content" },
  { table: "maintenance_requests", fields: "title|description|contractor_name|contractor_phone|notes|responsibility_note" },
  { table: "sms_messages", fields: "phone|body|error" },
]

function hasSensitiveProjection(source, table, fields) {
  const field = new RegExp(fields, "i")
  const direct = new RegExp(
    "\\.from\\([\\"']" + table + "[\\"']\\)\\s*\\.select\\(([^)]*)\\)",
    "g",
  )
  for (const match of source.matchAll(direct)) {
    const projection = match[1] || ""
    if (projection.includes("*") || field.test(projection)) return true
    if ((projection.includes(table.toUpperCase() + "_SELECT") || (table === "tenants" && projection.includes("TENANT_SELECT"))) && field.test(source)) return true
  }
  const relation = new RegExp("\\b" + table + "\\s*\\(([^)]*)\\)", "gi")
  for (const match of source.matchAll(relation)) {
    if (match[1] && (match[1].includes("*") || field.test(match[1]))) return true
  }
  return false
}

test("API routes decrypt every selected protected PII projection", async () => {
  const routes = await filesUnder(root)
  const failures = []
  for (const path of routes) {
    const source = await readFile(path, "utf8")
    for (const rule of rules) {
      if (!hasSensitiveProjection(source, rule.table, rule.fields)) continue
      const guard = new RegExp("decryptRow\\([\\"']" + rule.table + "[\\"']\\s*,|decryptField\\(")
      if (!guard.test(source)) failures.push(relative(root, path) + " selects protected " + rule.table + " data without decrypting it")
    }
  }
  assert.deepEqual(failures, [], failures.join("\n"))
})

test("API routes encrypt protected PII before insert/update/upsert", async () => {
  const routes = await filesUnder(root)
  const failures = []
  for (const path of routes) {
    const source = await readFile(path, "utf8")
    for (const rule of rules) {
      const tableWrite = new RegExp(
        "\\.from\\([\\"']" + rule.table + "[\\"']\\)[\\s\\S]{0,300}?\\.(?:insert|update|upsert)\\(",
        "i",
      )
      if (!tableWrite.test(source)) continue
      const guard = new RegExp("encryptRow\\([\\"']" + rule.table + "[\\"']")
      if (!guard.test(source)) failures.push(relative(root, path) + " writes protected " + rule.table + " data without encryptRow")
    }
  }
  assert.deepEqual(failures, [], failures.join("\n"))
})


test("all writes to PII-bearing tables pass through encryptRow", async () => {
  const routes = await filesUnder(root)
  const tables = ["tenants", "user_profiles", "documents", "c2b_transactions", "mpesa_transactions", "notes", "maintenance_requests", "sms_messages"]
  const failures = []
  for (const path of routes) {
    const source = await readFile(path, "utf8")
    for (const table of tables) {
      const write = new RegExp(
        "\\.from\\([\\"']" + table + "[\\"']\\)[\\s\\S]{0,400}?\\.(?:insert|update|upsert)\\(",
        "i",
      )
      if (write.test(source) && !new RegExp("encryptRow\\([\\"']" + table + "[\\"']").test(source)) {
        failures.push(relative(root, path) + " writes " + table + " without encryptRow")
      }
    }
  }
  assert.deepEqual(failures, [], failures.join("\\n"))
})
