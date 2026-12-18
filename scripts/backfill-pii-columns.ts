/**
 * Complete the column-level PII backfill declared by lib/crypto/pii-columns.ts.
 *
 * Run after the schema migrations and before migration 71:
 *   pnpm db:pii-backfill             # dry run
 *   pnpm db:pii-backfill -- --apply # write encrypted values / blind indexes
 *
 * This script is idempotent, verifies existing envelopes, reports counts only,
 * and redacts legacy provider payloads. It never logs plaintext or ciphertext.
 */
import { createClient } from "@supabase/supabase-js"
import {
  decryptField,
  encryptField,
  isCorruptEnvelope,
  isEncryptedField,
} from "@/lib/crypto/field-encryption"
import {
  PII_COLUMNS,
  blindIndexForSpec,
  type PiiColumnSpec,
} from "@/lib/crypto/pii-columns"

type Client = ReturnType<typeof createClient<any>>
const BATCH_SIZE = 200
const apply = process.argv.includes("--apply")

function hasValue(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0
}

async function columnExists(client: Client, table: string, column: string) {
  const { error } = await client.from(table).select(column).limit(0)
  if (!error) return true
  if (["42703", "PGRST204", "PGRST205", "42P01"].includes(error.code || "")) return false
  throw new Error("Could not inspect schema column " + table + "." + column + ": " + error.message)
}

function safeC2bRaw(raw: unknown) {
  const value = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
  const keys = ["TransID", "TransTime", "TransAmount", "BusinessShortCode", "BillRefNumber", "InvoiceNumber", "OrgAccountBalance", "ThirdPartyTransID", "TransactionType"]
  return Object.fromEntries(keys.filter((key) => value[key] !== undefined).map((key) => [key, value[key]]))
}

function safeStkResponse(raw: unknown) {
  const value = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
  const keys = ["ResponseCode", "ResponseDescription", "CustomerMessage", "MerchantRequestID", "CheckoutRequestID", "ResultCode", "ResultDesc"]
  return Object.fromEntries(keys.filter((key) => value[key] !== undefined).map((key) => [key, value[key]]))
}

function safeStkCallback(raw: unknown) {
  const root = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, any> : {}
  const callback = root.Body?.stkCallback ?? root
  const items = Array.isArray(callback.CallbackMetadata?.Item) ? callback.CallbackMetadata.Item : []
  const metadata = Object.fromEntries(items.filter((item: any) =>
    ["Amount", "MpesaReceiptNumber", "TransactionDate"].includes(String(item?.Name))
  ).map((item: any) => [String(item.Name), item.Value]))
  return {
    ResultCode: callback.ResultCode ?? null,
    ResultDesc: callback.ResultDesc ?? null,
    Amount: metadata.Amount ?? null,
    MpesaReceiptNumber: metadata.MpesaReceiptNumber ?? null,
    TransactionDate: metadata.TransactionDate ?? null,
  }
}

async function redactProviderPayloads(client: Client) {
  const tasks = [
    { table: "c2b_transactions", column: "raw", sanitize: safeC2bRaw },
    { table: "mpesa_transactions", column: "raw_response", sanitize: safeStkResponse },
    { table: "mpesa_transactions", column: "raw_callback", sanitize: safeStkCallback },
  ] as const
  let redacted = 0
  for (const task of tasks) {
    if (!await columnExists(client, task.table, task.column)) continue
    let lastId = "00000000-0000-0000-0000-000000000000"
    for (;;) {
      const { data, error } = await client.from(task.table).select("id," + task.column)
        .gt("id", lastId).order("id", { ascending: true }).limit(BATCH_SIZE)
      if (error) throw new Error("Could not scan provider payloads in " + task.table + ": " + error.message)
      if (!data?.length) break
      for (const row of data as unknown as Array<Record<string, unknown>>) {
        lastId = String(row.id)
        const sanitized = task.sanitize(row[task.column])
        if (JSON.stringify(sanitized) === JSON.stringify(row[task.column] ?? {})) continue
        redacted += 1
        if (apply) {
          const { error: updateError } = await client.from(task.table)
            .update({ [task.column]: sanitized }).eq("id", row.id)
          if (updateError) throw new Error("Could not redact provider payload in " + task.table + ": " + updateError.message)
        }
      }
      if (data.length < BATCH_SIZE) break
    }
  }
  return redacted
}

async function backfillTable(client: Client, table: string, specs: PiiColumnSpec[]) {
  const columns = new Set<string>(["id"])
  for (const spec of specs) {
    columns.add(spec.column)
    if (spec.blindIndexColumn) columns.add(spec.blindIndexColumn)
  }
  for (const column of columns) {
    if (!await columnExists(client, table, column)) {
      throw new Error("Required PII migration column is missing: " + table + "." + column)
    }
  }

  let scanned = 0
  let encrypted = 0
  let indexes = 0
  let lastId = "00000000-0000-0000-0000-000000000000"
  for (;;) {
    const { data, error } = await client.from(table).select([...columns].join(","))
      .gt("id", lastId).order("id", { ascending: true }).limit(BATCH_SIZE)
    if (error) throw new Error("Could not scan " + table + ": " + error.message)
    if (!data?.length) break

    for (const row of data as unknown as Array<Record<string, unknown>>) {
      scanned += 1
      lastId = String(row.id)
      const updates: Record<string, string> = {}
      for (const spec of specs) {
        const value = row[spec.column]
        if (!hasValue(value)) continue

        let plaintext: string
        if (isEncryptedField(value)) {
          plaintext = decryptField(value, { context: spec.context }) as string
        } else {
          if (isCorruptEnvelope(value)) {
            throw new Error("Corrupt encrypted envelope found in " + table + "." + spec.column + "; no values were changed.")
          }
          plaintext = value
          const ciphertext = encryptField(plaintext, { context: spec.context })
          if (!ciphertext) throw new Error("Could not encrypt " + table + "." + spec.column)
          updates[spec.column] = ciphertext
          encrypted += 1
        }

        if (spec.blindIndexColumn) {
          const expected = blindIndexForSpec(spec, plaintext)
          if (expected && row[spec.blindIndexColumn] !== expected) {
            updates[spec.blindIndexColumn] = expected
            indexes += 1
          }
        }
      }

      if (apply && Object.keys(updates).length) {
        const { error: updateError } = await client.from(table).update(updates).eq("id", row.id)
        if (updateError) throw new Error("Could not update encrypted values in " + table + ": " + updateError.message)
      }
    }
    if (data.length < BATCH_SIZE) break
  }
  return { table, scanned, encrypted, blindIndexes: indexes }
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) throw new Error("Supabase URL and SUPABASE_SERVICE_ROLE_KEY are required.")
  const client = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  const groups = new Map<string, PiiColumnSpec[]>()
  for (const spec of PII_COLUMNS) {
    if (spec.mode === "plaintext") continue
    const group = groups.get(spec.table) ?? []
    group.push(spec)
    groups.set(spec.table, group)
  }

  const report = []
  for (const [table, specs] of groups) report.push(await backfillTable(client, table, specs))
  const redactedPayloads = await redactProviderPayloads(client)

  console.log("PII backfill mode: " + (apply ? "APPLY" : "DRY RUN"))
  for (const row of report) {
    console.log("  " + row.table + ": rows=" + row.scanned + ", values_to_encrypt=" + row.encrypted + ", blind_indexes_to_write=" + row.blindIndexes)
  }
  console.log("  provider payloads to redact: " + redactedPayloads)
  if (!apply) console.log("No database values were changed. Review counts, then rerun with --apply.")
}

main().catch((error) => {
  console.error("PII backfill failed: " + (error instanceof Error ? error.message : "unknown error"))
  process.exitCode = 1
})
