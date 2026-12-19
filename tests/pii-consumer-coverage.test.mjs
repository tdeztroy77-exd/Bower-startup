import test from "node:test"
import assert from "node:assert/strict"
import { readdir, readFile } from "node:fs/promises"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const repoRoot = fileURLToPath(new URL("../", import.meta.url))
const roots = [join(repoRoot, "app"), join(repoRoot, "components")]
const piiTables = [
  { table: "tenants", fields: "full_name|first_name|last_name|email|phone|national_id|notes" },
  { table: "user_profiles", fields: "full_name|phone" },
  { table: "documents", fields: "name" },
  { table: "c2b_transactions", fields: "msisdn|first_name|middle_name|last_name" },
  { table: "mpesa_transactions", fields: "phone" },
  { table: "notes", fields: "title|content" },
  { table: "maintenance_requests", fields: "title|description|contractor_name|contractor_phone|notes|responsibility_note" },
  { table: "sms_messages", fields: "phone|body|error" },
  { table: "tenant_households", fields: "household_name|notes" },
  { table: "household_members", fields: "full_name|email|phone|relationship|notes" },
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

    const selectConstant = table === "tenants" ? "TENANT_SELECT"
      : table === "tenant_households" ? "HOUSEHOLD_SELECT"
      : table === "household_members" ? "MEMBER_SELECT"
      : null
    if (selectConstant && projection.includes(selectConstant) && field.test(source)) return true
    if (table === "tenants" && (projection.includes("HOUSEHOLD_SELECT") || projection.includes("MEMBER_SELECT")) && /tenants\([^)]*(full_name|email|phone)/i.test(source)) return true
    if (table === "household_members" && projection.includes("HOUSEHOLD_SELECT") && /household_members\([^)]*(full_name|email|phone|relationship|notes)/i.test(source)) return true
  }

  const selectStrings = [...source.matchAll(/\.select\(\s*["'`]([\s\S]*?)["'`]\s*\)/g)].map((match) => match[1])
  const relation = new RegExp("\\b" + table + "\\s*\\(([^)]*)\\)", "gi")
  for (const projection of selectStrings) {
    for (const match of projection.matchAll(relation)) {
      if (match[1] && (match[1].includes("*") || field.test(match[1]))) return true
    }
  }
  return false
}

test("application routes and components decrypt every selected protected PII projection", async () => {
  const files = (await Promise.all(roots.map(filesUnder))).flat()
  const failures = []
  for (const path of files) {
    const source = await readFile(path, "utf8")
    for (const rule of piiTables) {
      if (!hasSensitiveProjection(source, rule.table, rule.fields)) continue
      const guard = new RegExp(
        "decryptRow\\(\"" + rule.table + "\"\\s*,|decryptField\\(|mapHousehold\\(|mapHouseholdMember\\(",
      )
      if (!guard.test(source)) failures.push(relative(repoRoot, path) + " selects protected " + rule.table + " data without decrypting it")
    }
  }
  assert.deepEqual(failures, [], failures.join("\n"))
})

test("application routes and components encrypt writes to protected PII tables", async () => {
  const files = (await Promise.all(roots.map(filesUnder))).flat()
  const failures = []
  for (const path of files) {
    const source = await readFile(path, "utf8")
    const chunks = source.split(/\.from\("([^"]+)"\)/g)
    for (let index = 1; index < chunks.length; index += 2) {
      const table = chunks[index]
      const queryChain = chunks[index + 1] || ""
      const rule = piiTables.find((candidate) => candidate.table === table)
      if (!rule) continue
      const writes = /\.(?:insert|update|upsert)\(/.test(queryChain)
      const encrypted = queryChain.includes('encryptRow("' + table + '"')
      if (writes && !encrypted) {
        failures.push(relative(repoRoot, path) + " writes " + table + " without encryptRow")
      }
    }
  }
  assert.deepEqual(failures, [], failures.join("\n"))
})
