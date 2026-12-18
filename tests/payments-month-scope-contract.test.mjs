import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const paymentRoute = await readFile(join(here, "../app/api/payments/route.ts"), "utf8")

test("monthly finance query can include payments settled during the month", () => {
  assert.match(paymentRoute, /include_paid_month/)
  assert.match(paymentRoute, /and\(due_date\.gte\.\$\{start\},due_date\.lte\.\$\{end\}\),and\(paid_date\.gte\.\$\{start\},paid_date\.lte\.\$\{end\}\)/)
  assert.match(paymentRoute, /query = query\.gte\("due_date", start\)\.lte\("due_date", end\)/)
})
