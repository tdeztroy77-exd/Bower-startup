/**
 * One-time migration helper for tenant private profile and contact data.
 *
 * Run AFTER migration 70 and migration 65, but BEFORE migration 71:
 *   pnpm db:tenant-private-backfill                 # dry run
 *   pnpm db:tenant-private-backfill -- --apply      # write encrypted values
 *
 * The default is read-only. Output contains counts only, never PII.
 */
import { createClient } from "@supabase/supabase-js"
import { decryptField, encryptField, isEncryptedField } from "@/lib/crypto/field-encryption"

type BackfillClient = ReturnType<typeof createClient<any>>

const PRIVATE_FIELDS = [
  "middle_name",
  "legal_name",
  "preferred_name",
  "date_of_birth",
  "nationality",
  "organisation_registration_number",
  "organisation_registration_country",
  "postal_address",
  "city",
  "county",
  "country",
] as const

const BATCH_SIZE = 250
const apply = process.argv.includes("--apply")

function hasValue(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0
}

async function columnExists(client: BackfillClient, table: string, column: string) {
  const { error } = await client.from(table).select(column).limit(0)
  if (!error) return true
  if (["42703", "PGRST204", "PGRST205", "42P01"].includes(error.code || "")) return false
  throw new Error(`Could not inspect ${table}.${column}: ${error.message}`)
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) throw new Error("Supabase URL and SUPABASE_SERVICE_ROLE_KEY are required.")

  const client = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const availableFields: string[] = []
  const hasNationalId = await columnExists(client, "tenants", "national_id")
  const hasIdentifierTable = await columnExists(client, "tenant_identifiers", "encrypted_value")
  if (hasNationalId && !hasIdentifierTable) throw new Error("Apply the tenant identity schema migration before migrating national identifiers.")
  for (const field of PRIVATE_FIELDS) {
    if (await columnExists(client, "tenants", field)) availableFields.push(field)
  }

  let tenantsScanned = 0
  let privateRowsWritten = 0
  let privateRowsSkipped = 0
  let nationalIdentifierRowsMigrated = 0
  let contactValuesEncrypted = 0
  let emergencyValuesEncrypted = 0
  let addressValuesEncrypted = 0
  let identifierValuesEncrypted = 0

  let lastId = "00000000-0000-0000-0000-000000000000"
  for (;;) {
    const selectFields = ["id", "user_id", "company_id", ...availableFields, ...(hasNationalId ? ["national_id"] : [])].join(",")
    const { data: tenants, error } = await client.from("tenants")
      .select(selectFields)
      .gt("id", lastId)
      .order("id", { ascending: true })
      .limit(BATCH_SIZE)
    if (error) throw new Error(`Could not scan tenant private fields: ${error.message}`)
    if (!tenants?.length) break

    for (const tenant of tenants as unknown as Array<Record<string, unknown>>) {
      tenantsScanned += 1
      lastId = String(tenant.id)
      const legacyPayload: Record<string, string> = {}
      for (const field of availableFields) {
        if (hasValue(tenant[field])) legacyPayload[field] = tenant[field].trim()
      }
      if (Object.keys(legacyPayload).length === 0) {
        privateRowsSkipped += 1
        continue
      }

      const { data: existing, error: existingError } = await client
        .from("tenant_private_details")
        .select("payload_ciphertext")
        .eq("tenant_id", tenant.id)
        .maybeSingle()
      if (existingError) throw new Error(`Could not inspect encrypted tenant details: ${existingError.message}`)

      if (existing?.payload_ciphertext) {
        if (!apply) {
          privateRowsSkipped += 1
          continue
        }
        const decoded = decryptField(existing.payload_ciphertext, {
          context: "tenant_private_details.payload_ciphertext",
        })
        const parsed = JSON.parse(decoded) as Record<string, string>
        for (const [field, value] of Object.entries(legacyPayload)) {
          if (!hasValue(parsed[field])) parsed[field] = value
        }
        const payloadCiphertext = encryptField(JSON.stringify(parsed), {
          context: "tenant_private_details.payload_ciphertext",
        })
        const { error: updateError } = await client.from("tenant_private_details")
          .update({ payload_ciphertext: payloadCiphertext, updated_at: new Date().toISOString() })
          .eq("tenant_id", tenant.id)
        if (updateError) throw new Error(`Could not merge encrypted tenant details: ${updateError.message}`)
      } else if (apply) {
        const payloadCiphertext = encryptField(JSON.stringify(legacyPayload), {
          context: "tenant_private_details.payload_ciphertext",
        })
        const { error: insertError } = await client.from("tenant_private_details").insert({
          tenant_id: tenant.id,
          user_id: tenant.user_id,
          company_id: tenant.company_id,
          payload_ciphertext: payloadCiphertext,
        })
        if (insertError) throw new Error(`Could not write encrypted tenant details: ${insertError.message}`)
      }
      privateRowsWritten += 1

      if (hasNationalId && hasIdentifierTable && hasValue(tenant.national_id)) {
        const storedNationalId = String(tenant.national_id)
        const nationalId = isEncryptedField(storedNationalId)
          ? decryptField(storedNationalId, { context: "tenants.national_id" })
          : storedNationalId

        const { data: existingIdentifier, error: identifierLookupError } = await client
          .from("tenant_identifiers")
          .select("id,encrypted_value")
          .eq("tenant_id", tenant.id)
          .eq("identifier_type", "national_id")
          .maybeSingle()
        if (identifierLookupError) throw new Error(`Could not inspect tenant identifier record: ${identifierLookupError.message}`)

        if (existingIdentifier?.encrypted_value && isEncryptedField(existingIdentifier.encrypted_value)) {
          decryptField(existingIdentifier.encrypted_value, { context: "tenant_identifiers.encrypted_value" })
        } else {
          nationalIdentifierRowsMigrated += 1
          const encryptedIdentifier = encryptField(nationalId, {
            context: "tenant_identifiers.encrypted_value",
          })
          if (apply) {
            const identifierValues = {
              identifier_last4: nationalId.slice(-4),
              encrypted_value: encryptedIdentifier,
              updated_at: new Date().toISOString(),
            }
            const { error: identifierWriteError } = existingIdentifier
              ? await client.from("tenant_identifiers").update(identifierValues).eq("id", existingIdentifier.id)
              : await client.from("tenant_identifiers").insert({
                  tenant_id: tenant.id,
                  user_id: tenant.user_id,
                  company_id: tenant.company_id,
                  identifier_type: "national_id",
                  ...identifierValues,
                })
            if (identifierWriteError) throw new Error(`Could not migrate tenant identifier: ${identifierWriteError.message}`)
          }
        }
      }
    }

    if (tenants.length < BATCH_SIZE) break
  }

  for (const [table, fields, contextPrefix] of [
    ["tenant_contacts", ["contact_value"], "tenant_contacts"],
    ["tenant_emergency_contacts", ["full_name", "phone", "email"], "tenant_emergency_contacts"],
    ["tenant_addresses", ["address_line_1", "address_line_2", "city", "county", "postal_code", "country"], "tenant_addresses"],
    ["tenant_identifiers", ["encrypted_value"], "tenant_identifiers"],
  ] as const) {
    const present: string[] = []
    const hasUpdatedAt = await columnExists(client, table, "updated_at")
    for (const field of fields) {
      if (await columnExists(client, table, field)) present.push(field)
    }
    if (present.length === 0) continue

    let tableLastId = "00000000-0000-0000-0000-000000000000"
    for (;;) {
      const { data: rows, error } = await client.from(table)
        .select(["id", ...present].join(","))
        .gt("id", tableLastId)
        .order("id", { ascending: true })
        .limit(BATCH_SIZE)
      if (error) throw new Error(`Could not scan ${table}: ${error.message}`)
      if (!rows?.length) break

      for (const row of rows as unknown as Array<Record<string, unknown>>) {
        tableLastId = String(row.id)
        const updates: Record<string, string> = {}
        for (const field of present) {
          const value = row[field]
          if (!hasValue(value)) continue
          if (isEncryptedField(value)) {
            decryptField(value, { context: `${contextPrefix}.${field}` })
            continue
          }
          if (apply) {
            const encrypted = encryptField(value, { context: `${contextPrefix}.${field}` })
            if (encrypted) updates[field] = encrypted
          }
          if (table === "tenant_contacts") contactValuesEncrypted += 1
          else if (table === "tenant_emergency_contacts") emergencyValuesEncrypted += 1
          else if (table === "tenant_addresses") addressValuesEncrypted += 1
          else if (table === "tenant_identifiers") identifierValuesEncrypted += 1
        }
        if (apply && Object.keys(updates).length > 0) {
          const { error: updateError } = await client.from(table).update({
            ...updates,
            ...(hasUpdatedAt ? { updated_at: new Date().toISOString() } : {}),
          }).eq("id", row.id)
          if (updateError) throw new Error(`Could not encrypt a ${table} record: ${updateError.message}`)
        }
      }

      if (rows.length < BATCH_SIZE) break
    }
  }

  console.log(`Tenant private-data backfill: ${apply ? "APPLY" : "DRY RUN"}`)
  console.log(`  tenant rows scanned: ${tenantsScanned}`)
  console.log(`  private detail rows ${apply ? "written/merged" : "to create/merge"}: ${privateRowsWritten}`)
  console.log(`  private detail rows skipped: ${privateRowsSkipped}`)
  console.log(`  national identifiers ${apply ? "migrated" : "to migrate"}: ${nationalIdentifierRowsMigrated}`)
  console.log(`  alternate contact values ${apply ? "encrypted" : "to encrypt"}: ${contactValuesEncrypted}`)
  console.log(`  emergency contact values ${apply ? "encrypted" : "to encrypt"}: ${emergencyValuesEncrypted}`)
  console.log(`  address values ${apply ? "encrypted" : "to encrypt"}: ${addressValuesEncrypted}`)
  console.log(`  identifier values ${apply ? "encrypted" : "to encrypt"}: ${identifierValuesEncrypted}`)
  if (!apply) console.log("  No database values were changed. Re-run with --apply only after reviewing the dry-run counts.")
}

main().catch((error) => {
  console.error(`Tenant private-data backfill failed: ${error instanceof Error ? error.message : "unknown error"}`)
  process.exitCode = 1
})
