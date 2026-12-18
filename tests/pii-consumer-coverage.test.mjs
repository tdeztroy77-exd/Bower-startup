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

test("API routes do not expose encrypted PII columns without a server-side decryptor", async () => {
  const routes = await filesUnder(root)
  const failures = []
  const rules = [
    {
      table: /\.from\(["']tenants["']\)|\btenants\s*\([^)]*(?:full_name|first_name|last_name|email|phone)/i,
      projection: /\.select\(\s*(?:["'`][^"'`]*(?:full_name|first_name|last_name|email|phone|national_id|\*)|TENANT_SELECT)/i,
      guard: /decryptRow\(["']tenants["']\)|decryptField\(/,
      label: "tenant identity",
    },
    {
      table: /\.from\(["']user_profiles["']\)/i,
      projection: /\.select\(\s*["'`][^"'`]*(?:full_name|phone|\*)/i,
      guard: /decryptRow\(["']user_profiles["']\)|decryptField\(/,
      label: "user profile",
    },
    {
      table: /\.from\(["']documents["']\)/i,
      projection: /\.select\(\s*["'`][^"'`]*(?:name|\*)/i,
      guard: /decryptRow\(["']documents["']\)|decryptField\(/,
      label: "document metadata",
    },
    {
      table: /\.from\(["']c2b_transactions["']\)/i,
      projection: /\.select\(\s*["'`][^"'`]*(?:msisdn|first_name|middle_name|last_name|\*)/i,
      guard: /decryptRow\(["']c2b_transactions["']\)|decryptField\(/,
      label: "C2B payer identity",
    },
    {
      table: /\.from\(["']mpesa_transactions["']\)/i,
      projection: /\.select\(\s*["'`][^"'`]*(?:phone|\*)/i,
      guard: /decryptRow\(["']mpesa_transactions["']\)|decryptField\(/,
      label: "STK payer identity",
    },
  ]

  for (const path of routes) {
    const source = await readFile(path, "utf8")
    for (const rule of rules) {
      if (rule.table.test(source) && rule.projection.test(source) && !rule.guard.test(source)) {
        failures.push(relative(root, path) + " reads " + rule.label + " without a decryptor")
      }
    }
  }
  assert.deepEqual(failures, [], failures.join("\n"))
})

test("tenant and provider PII mutations use the encryption row helper", async () => {
  const routes = await filesUnder(root)
  const failures = []
  const rules = [
    { table: /\.from\(["']tenants["']\)/, write: /\.(?:insert|update)\s*\(/, fields: /full_name|first_name|last_name|email|phone|national_id/, guard: /encryptRow\(["']tenants["']\)/, label: "tenant" },
    { table: /\.from\(["']user_profiles["']\)/, write: /\.(?:insert|update)\s*\(/, fields: /full_name|phone/, guard: /encryptRow\(["']user_profiles["']\)/, label: "profile" },
    { table: /\.from\(["']documents["']\)/, write: /\.(?:insert|update)\s*\(/, fields: /\bname\b/, guard: /encryptRow\(["']documents["']\)/, label: "document" },
    { table: /\.from\(["']c2b_transactions["']\)/, write: /\.(?:insert|upsert|update)\s*\(/, fields: /msisdn|first_name|middle_name|last_name/, guard: /encryptRow\(["']c2b_transactions["']\)/, label: "C2B" },
    { table: /\.from\(["']mpesa_transactions["']\)/, write: /\.(?:insert|upsert|update)\s*\(/, fields: /\bphone\b/, guard: /encryptRow\(["']mpesa_transactions["']\)/, label: "STK" },
  ]
  for (const path of routes) {
    const source = await readFile(path, "utf8")
    for (const rule of rules) {
      if (rule.table.test(source) && rule.write.test(source) && rule.fields.test(source) && !rule.guard.test(source)) {
        failures.push(relative(root, path) + " writes " + rule.label + " PII without encryptRow")
      }
    }
  }
  assert.deepEqual(failures, [], failures.join("\n"))
})
