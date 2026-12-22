/**
 * lib/crypto/pii-columns.ts
 *
 * The per-column encryption plan for Bower, expressed as code so the
 * read and write paths cannot drift from the documented design
 * and the current Supabase schema.
 *
 * WHAT THIS IS
 *   A list of every database column that holds PII, the mode used to protect
 *   it and — for the few columns that must stay searchable — the sibling
 *   column that holds the deterministic blind index. `encryptRow` / `decryptRow`
 *   apply the plan to a whole row so a route never has to remember which
 *   fields are sensitive.
 *
 * THE SCHEMA THIS PLAN IS BUILT FROM
 *   The live Supabase public schema is authoritative. This list is explicit:
 *   only fields represented here are encrypted by the row helpers. The
 *   backfill script probes Supabase PostgREST for each planned column before
 *   processing it, so schema differences are reported rather than guessed.
 *
 *   Current planned fields include tenant identity/contact, owner profiles,
 *   M-Pesa payer identity, document filenames, household labels/member identity,
 *   operational notes, maintenance free text and SMS recipient/message content. When a new PII field is added
 *   to Supabase, update this plan, corresponding read/write paths and migrations.
 *   Absence from this plan does not mean a field is non-sensitive.
 *
 * RUNTIME: Node.js only (imports node:crypto through ./field-encryption).
 */

import {
  blindIndex,
  decryptField,
  decryptFieldWithRotation,
  encryptField,
  FieldEncryptionError,
  getEnvelopeKeyId,
  getKeyRegistry,
  isCorruptEnvelope,
  isEncryptedField,
} from "./field-encryption"

/* -------------------------------------------------------------------------- */
/* The plan                                                                    */
/* -------------------------------------------------------------------------- */

export type FieldMode =
  /** AES-256-GCM with a fresh random IV on every write. Not searchable. */
  | "randomised"
  /**
   * AES-256-GCM for the value, plus a deterministic HMAC-SHA256 blind index
   * in a sibling column so the value stays searchable without revealing it.
   */
  | "blind-index"
  /** Deliberately not encrypted — see `rationale` for why. */
  | "plaintext"

export type LookupStrategy =
  /** Display only. Decrypt on read, never query by it. */
  | "none"
  /** Match with `WHERE <blindIndexColumn> = ANY($1)`. */
  | "blind-index"
  /** Load the candidate rows, decrypt in the app, compare in memory. */
  | "decrypt-in-app"

/** How a blind index is derived from the plaintext. */
export type BlindIndexKind = "phone-e164" | "email" | "text"

export interface PiiColumnSpec {
  /** Table the column belongs to. */
  table: string
  /** The column that holds the ciphertext (and the plaintext during migration). */
  column: string
  mode: FieldMode
  /** AAD context. Must be stable for the life of the column. */
  context: string
  lookup: LookupStrategy
  /** Sibling column holding the blind index (mode `blind-index` only). */
  blindIndexColumn?: string
  /**
   * Normaliser applied before computing the blind index. This IS the
   * blind-index kind — see `blindIndexKindFor()`.
   */
  normalize?: BlindIndexKind
  /** Why this column is treated the way it is. */
  rationale: string
}

/**
 * The plan. Every column listed here must be handled by `encryptRow` /
 * `decryptRow` on both the read and the write path.
 *
 * Blind-index columns are named `<column>_blind_index` (see
 * supabase-setup/59-pii-blind-indexes.sql). The design document used the shorter
 * `<column>_bidx`; the SQL in 005-encryption.sql is the authority.
 */
export const PII_COLUMNS: readonly PiiColumnSpec[] = [
  /* ---------------------------------------------------------------- tenants */
  {
    table: "tenants",
    column: "national_id",
    mode: "randomised",
    context: "tenants.national_id",
    lookup: "none",
    rationale:
      "Kenyan national ID — the highest-value field in the schema (CRYPTO-001). Displayed, never searched, so a randomised envelope is enough: no blind index, no equality leakage.",
  },
  {
    table: "tenants",
    column: "full_name",
    mode: "randomised",
    context: "tenants.full_name",
    lookup: "none",
    rationale:
      "The tenant's legal name. Personal data under the Data Protection Act 2019. Displayed only. The lease-expiry SQL scan must never select or interpolate this field; migration 80 preserves that invariant.",
  },
  {
    table: "tenants",
    column: "first_name",
    mode: "randomised",
    context: "tenants.first_name",
    lookup: "none",
    rationale: "Part of the tenant's legal name. Displayed only.",
  },
  {
    table: "tenants",
    column: "last_name",
    mode: "randomised",
    context: "tenants.last_name",
    lookup: "none",
    rationale: "Part of the tenant's legal name. Displayed only.",
  },
  {
    table: "tenants",
    column: "email",
    mode: "blind-index",
    context: "tenants.email",
    lookup: "blind-index",
    blindIndexColumn: "email_blind_index",
    normalize: "email",
    rationale:
      "Contact detail. Encrypted with a fresh IV (so the column leaks no equality) plus a deterministic blind index so 'find the tenant by email' works without decrypting the whole table. The design (§7) kept this column randomised because the product did not search by email yet; the blind index is purely additive.",
  },
  {
    table: "tenants",
    column: "phone",
    mode: "blind-index",
    context: "tenants.phone",
    lookup: "blind-index",
    blindIndexColumn: "phone_blind_index",
    normalize: "phone-e164",
    rationale:
      "Looked up by phone in the M-Pesa C2B validation path (app/api/mpesa/c2b/validation/route.ts:75-80) and compared in memory by the reconciliation engine (lib/reconcile.ts). Encrypted plus a blind index, or the public validation endpoint silently stops matching tenants (CRYPTO-002).",
  },
  {
    table: "tenants",
    column: "notes",
    mode: "randomised",
    context: "tenants.notes",
    lookup: "none",
    rationale: "Internal tenant notes can contain personal, dispute or access information.",
  },
  {
    table: "tenants",
    column: "emergency_contact_name",
    mode: "randomised",
    context: "tenants.emergency_contact_name",
    lookup: "none",
    rationale:
      "Legacy emergency contact name kept on the tenants row until migration 81 retires the column. Encrypted like the dedicated tenant_emergency_contacts record; display only.",
  },
  {
    table: "tenants",
    column: "emergency_contact_phone",
    mode: "randomised",
    context: "tenants.emergency_contact_phone",
    lookup: "none",
    rationale:
      "Legacy emergency contact phone number kept on the tenants row until migration 81 retires the column. Encrypted like the dedicated tenant_emergency_contacts record; never searched.",
  },
  {
    table: "tenants",
    column: "emergency_contact_email",
    mode: "randomised",
    context: "tenants.emergency_contact_email",
    lookup: "none",
    rationale:
      "Legacy emergency contact email kept on the tenants row until migration 81 retires the column. Encrypted like the dedicated tenant_emergency_contacts record; never searched.",
  },

  /* ------------------------------------------------------- tenant addresses */
  {
    table: "tenant_addresses",
    column: "address_line_1",
    mode: "randomised",
    context: "tenant_addresses.address_line_1",
    lookup: "none",
    rationale: "Tenant residential, postal or registered address line. Stored encrypted and accessed through trusted server workflows.",
  },
  {
    table: "tenant_addresses",
    column: "address_line_2",
    mode: "randomised",
    context: "tenant_addresses.address_line_2",
    lookup: "none",
    rationale: "Secondary tenant address line. Stored encrypted.",
  },
  {
    table: "tenant_addresses",
    column: "city",
    mode: "randomised",
    context: "tenant_addresses.city",
    lookup: "none",
    rationale: "Tenant address locality. Stored encrypted.",
  },
  {
    table: "tenant_addresses",
    column: "county",
    mode: "randomised",
    context: "tenant_addresses.county",
    lookup: "none",
    rationale: "Tenant address county or region. Stored encrypted.",
  },
  {
    table: "tenant_addresses",
    column: "postal_code",
    mode: "randomised",
    context: "tenant_addresses.postal_code",
    lookup: "none",
    rationale: "Tenant address postal code. Stored encrypted.",
  },
  {
    table: "tenant_addresses",
    column: "country",
    mode: "randomised",
    context: "tenant_addresses.country",
    lookup: "none",
    rationale: "Tenant address country. Stored encrypted.",
  },
  {
    table: "tenant_identifiers",
    column: "encrypted_value",
    mode: "randomised",
    context: "tenant_identifiers.encrypted_value",
    lookup: "none",
    rationale: "Government or business identifier. Stored as application-encrypted ciphertext; last-four metadata is the only display aid.",
  },

  /* ---------------------------------------------------------- tenant contacts */
  {
    table: "tenant_contacts",
    column: "contact_value",
    mode: "randomised",
    context: "tenant_contacts.contact_value",
    lookup: "none",
    rationale: "Alternate tenant contact channel. Served only through the permission-checked Node.js API after decryption.",
  },
  {
    table: "tenant_emergency_contacts",
    column: "full_name",
    mode: "randomised",
    context: "tenant_emergency_contacts.full_name",
    lookup: "none",
    rationale: "Emergency contact name. Stored encrypted and returned only through the permission-checked Node.js API.",
  },
  {
    table: "tenant_emergency_contacts",
    column: "phone",
    mode: "randomised",
    context: "tenant_emergency_contacts.phone",
    lookup: "none",
    rationale: "Emergency contact phone number. Stored encrypted and returned only through the permission-checked Node.js API.",
  },
  {
    table: "tenant_emergency_contacts",
    column: "email",
    mode: "randomised",
    context: "tenant_emergency_contacts.email",
    lookup: "none",
    rationale: "Emergency contact email. Stored encrypted and returned only through the permission-checked Node.js API.",
  },

  /* -------------------------------------------------------- c2b_transactions */
  {
    table: "c2b_transactions",
    column: "msisdn",
    mode: "blind-index",
    context: "c2b_transactions.msisdn",
    lookup: "blind-index",
    blindIndexColumn: "msisdn_blind_index",
    normalize: "phone-e164",
    rationale:
      "The payer's MSISDN (CRYPTO-003). Personal data about a third party with no tenant FK behind it. Encrypted plus a blind index so the payer can be matched by phone without a cross-tenant table scan.",
  },
  {
    table: "c2b_transactions",
    column: "first_name",
    mode: "randomised",
    context: "c2b_transactions.first_name",
    lookup: "none",
    rationale: "Payer legal name (CRYPTO-003). Displayed only.",
  },
  {
    table: "c2b_transactions",
    column: "middle_name",
    mode: "randomised",
    context: "c2b_transactions.middle_name",
    lookup: "none",
    rationale: "Payer legal name (CRYPTO-003). Displayed only.",
  },
  {
    table: "c2b_transactions",
    column: "last_name",
    mode: "randomised",
    context: "c2b_transactions.last_name",
    lookup: "none",
    rationale: "Payer legal name (CRYPTO-003). Displayed only.",
  },
  {
    table: "c2b_transactions",
    column: "raw",
    mode: "plaintext",
    context: "c2b_transactions.raw",
    lookup: "none",
    rationale:
      "NOT a column to encrypt — REDACT it (CRYPTO-004). The whole Daraja payload duplicates MSISDN, payer name and receipt. Keep only TransID, TransTime, TransAmount, BusinessShortCode, BillRefNumber, MpesaReceiptNumber and ResultCode.",
  },

  /* ------------------------------------------------------ mpesa_transactions */
  {
    table: "mpesa_transactions",
    column: "phone",
    mode: "blind-index",
    context: "mpesa_transactions.phone",
    lookup: "blind-index",
    blindIndexColumn: "phone_blind_index",
    normalize: "phone-e164",
    rationale:
      "MSISDN of the payer on an STK push (supabase-setup/09-mpesa.sql, CRYPTO-003). Encrypted plus a blind index so the payer can be found by phone without decrypting every transaction.",
  },
  {
    table: "mpesa_transactions",
    column: "raw_response",
    mode: "plaintext",
    context: "mpesa_transactions.raw_response",
    lookup: "none",
    rationale:
      "Redact to the whitelist, as for c2b_transactions.raw (CRYPTO-004). The Daraja response echoes the MSISDN and the payer name.",
  },
  {
    table: "mpesa_transactions",
    column: "raw_callback",
    mode: "plaintext",
    context: "mpesa_transactions.raw_callback",
    lookup: "none",
    rationale:
      "Redact to the whitelist, as for c2b_transactions.raw (CRYPTO-004). The Daraja callback body echoes the MSISDN and the payer name.",
  },

  /* ----------------------------------------------------------- user_profiles */
  {
    table: "user_profiles",
    column: "phone",
    mode: "blind-index",
    context: "user_profiles.phone",
    lookup: "blind-index",
    blindIndexColumn: "phone_blind_index",
    normalize: "phone-e164",
    rationale:
      "The landlord's own phone number (supabase-setup/00-signup-bootstrap.sql). Encrypted plus a blind index so it can still be matched against a payer's MSISDN without decrypting every row.",
  },
  {
    table: "user_profiles",
    column: "full_name",
    mode: "randomised",
    context: "user_profiles.full_name",
    lookup: "none",
    rationale:
      "The landlord's legal name (supabase-setup/00-signup-bootstrap.sql). Displayed only.",
  },

  /* -------------------------------------------------------------- documents */
  {
    table: "documents",
    column: "name",
    mode: "randomised",
    context: "documents.name",
    lookup: "none",
    rationale:
      "The document filename (supabase-setup/01-create-tables.sql) — for identity documents this is itself identifying ('Wanjiku_National_ID.pdf'). Encrypted; never searched, so no blind index.",
  },

  {
    table: "documents",
    column: "notes",
    mode: "randomised",
    context: "documents.notes",
    lookup: "none",
    rationale: "Document notes can contain tenancy, ownership, financial or identity details.",
  },
  {
    table: "document_versions",
    column: "file_name",
    mode: "randomised",
    context: "document_versions.file_name",
    lookup: "none",
    rationale: "Original filenames can contain tenant names, identity numbers or other personal information.",
  },
  {
    table: "document_versions",
    column: "content_ciphertext",
    mode: "randomised",
    context: "document_versions.content_ciphertext",
    lookup: "none",
    rationale: "Editable document content can contain contracts, identity records and other sensitive customer data.",
  },
  {
    table: "document_versions",
    column: "version_note",
    mode: "randomised",
    context: "document_versions.version_note",
    lookup: "none",
    rationale: "Version notes may include sensitive document or tenancy context.",
  },
  {
    table: "document_template_versions",
    column: "content_ciphertext",
    mode: "randomised",
    context: "document_template_versions.content_ciphertext",
    lookup: "none",
    rationale: "Customer-authored reusable template content is workspace-confidential.",
  },
  {
    table: "document_template_versions",
    column: "version_note",
    mode: "randomised",
    context: "document_template_versions.version_note",
    lookup: "none",
    rationale: "Template version notes may contain internal or personal details.",
  },
  {
    table: "document_deliveries",
    column: "recipient_email",
    mode: "randomised",
    context: "document_deliveries.recipient_email",
    lookup: "none",
    rationale: "Document delivery recipient email address.",
  },
  {
    table: "document_deliveries",
    column: "recipient_phone",
    mode: "randomised",
    context: "document_deliveries.recipient_phone",
    lookup: "none",
    rationale: "Document delivery recipient phone number.",
  },
  {
    table: "esign_requests",
    column: "signer_name",
    mode: "randomised",
    context: "esign_requests.signer_name",
    lookup: "none",
    rationale: "Legal signer identity captured during document signing.",
  },
  {
    table: "esign_requests",
    column: "signer_email",
    mode: "randomised",
    context: "esign_requests.signer_email",
    lookup: "none",
    rationale: "Legal signer contact email captured during document signing.",
  },
  {
    table: "esign_requests",
    column: "signer_ip",
    mode: "randomised",
    context: "esign_requests.signer_ip",
    lookup: "none",
    rationale: "Signer IP address retained as part of the signature audit trail.",
  },
  {
    table: "esign_requests",
    column: "signer_agent",
    mode: "randomised",
    context: "esign_requests.signer_agent",
    lookup: "none",
    rationale: "Signer user-agent metadata retained as part of the signature audit trail.",
  },
  {
    table: "esign_requests",
    column: "signed_docx",
    mode: "randomised",
    context: "esign_requests.signed_docx",
    lookup: "none",
    rationale: "Legacy signed document content; retained encrypted while version-bound signing replaces the old template flow.",
  },
  {
    table: "esign_events",
    column: "name",
    mode: "randomised",
    context: "esign_events.name",
    lookup: "none",
    rationale: "Signer name in the append-only signature audit trail.",
  },
  {
    table: "esign_events",
    column: "email",
    mode: "randomised",
    context: "esign_events.email",
    lookup: "none",
    rationale: "Signer email in the append-only signature audit trail.",
  },
  {
    table: "esign_events",
    column: "ip",
    mode: "randomised",
    context: "esign_events.ip",
    lookup: "none",
    rationale: "Signer IP address in the append-only signature audit trail.",
  },
  {
    table: "esign_events",
    column: "user_agent",
    mode: "randomised",
    context: "esign_events.user_agent",
    lookup: "none",
    rationale: "Signer user-agent metadata in the append-only signature audit trail.",
  },

  {
    table: "tenant_households",
    column: "household_name",
    mode: "randomised",
    context: "tenant_households.household_name",
    lookup: "none",
    rationale: "Household labels can contain family names or other identifying information.",
  },
  {
    table: "tenant_households",
    column: "notes",
    mode: "randomised",
    context: "tenant_households.notes",
    lookup: "none",
    rationale: "Household notes can contain sensitive family, tenancy or access information.",
  },
  {
    table: "household_members",
    column: "full_name",
    mode: "randomised",
    context: "household_members.full_name",
    lookup: "none",
    rationale: "Occupant-only household member identity; linked tenant identities resolve through the tenant relation.",
  },
  {
    table: "household_members",
    column: "email",
    mode: "randomised",
    context: "household_members.email",
    lookup: "none",
    rationale: "Occupant-only household member contact email.",
  },
  {
    table: "household_members",
    column: "phone",
    mode: "randomised",
    context: "household_members.phone",
    lookup: "none",
    rationale: "Occupant-only household member contact phone.",
  },
  {
    table: "household_members",
    column: "relationship",
    mode: "randomised",
    context: "household_members.relationship",
    lookup: "none",
    rationale: "Family or household relationship is sensitive personal context.",
  },
  {
    table: "household_members",
    column: "notes",
    mode: "randomised",
    context: "household_members.notes",
    lookup: "none",
    rationale: "Household member notes can contain sensitive personal information.",
  },

  /* ------------------------------------------------------ operational PII */
  {
    table: "notes",
    column: "title",
    mode: "randomised",
    context: "notes.title",
    lookup: "none",
    rationale: "User-authored note titles can contain tenant or owner personal data.",
  },
  {
    table: "notes",
    column: "content",
    mode: "randomised",
    context: "notes.content",
    lookup: "none",
    rationale: "User-authored notes can contain personal information and access instructions.",
  },
  {
    table: "maintenance_requests",
    column: "title",
    mode: "randomised",
    context: "maintenance_requests.title",
    lookup: "none",
    rationale: "Maintenance titles may identify occupants or contain private access details.",
  },
  {
    table: "maintenance_requests",
    column: "description",
    mode: "randomised",
    context: "maintenance_requests.description",
    lookup: "none",
    rationale: "Maintenance descriptions may contain occupant personal information.",
  },
  {
    table: "maintenance_requests",
    column: "contractor_name",
    mode: "randomised",
    context: "maintenance_requests.contractor_name",
    lookup: "none",
    rationale: "Contractor contact identity is personal data.",
  },
  {
    table: "maintenance_requests",
    column: "contractor_phone",
    mode: "randomised",
    context: "maintenance_requests.contractor_phone",
    lookup: "none",
    rationale: "Contractor phone is personal data.",
  },
  {
    table: "maintenance_requests",
    column: "notes",
    mode: "randomised",
    context: "maintenance_requests.notes",
    lookup: "none",
    rationale: "Maintenance notes may contain tenant or contractor personal data.",
  },
  {
    table: "maintenance_requests",
    column: "responsibility_note",
    mode: "randomised",
    context: "maintenance_requests.responsibility_note",
    lookup: "none",
    rationale: "Responsibility notes may contain personal or dispute details.",
  },
  {
    table: "sms_messages",
    column: "phone",
    mode: "randomised",
    context: "sms_messages.phone",
    lookup: "none",
    rationale: "Recipient phone number is personal data; no phone search is required in message history.",
  },
  {
    table: "sms_messages",
    column: "body",
    mode: "randomised",
    context: "sms_messages.body",
    lookup: "none",
    rationale: "Message text can include tenant names, balances and private tenancy details.",
  },
  {
    table: "sms_messages",
    column: "error",
    mode: "randomised",
    context: "sms_messages.error",
    lookup: "none",
    rationale: "Provider errors may echo recipient details and must be protected at rest.",
  },
]

/** Every table the plan touches, in a stable order. */
export const PII_TABLES: readonly string[] = Array.from(
  new Set(PII_COLUMNS.map((spec) => spec.table)),
)

/* -------------------------------------------------------------------------- */
/* Normalisers                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Normalise a Kenyan phone number to E.164 (`2547XXXXXXXX`).
 *
 * This MUST produce byte-identical output to `normalizePhone` in
 * lib/mpesa/daraja.ts:249-255 — otherwise a blind index computed on the write
 * path will not match one computed on the lookup path. The recommended change
 * is to make lib/mpesa/daraja.ts import this function, so there is exactly one
 * implementation. (That edit is outside the scope of the encryption-core
 * change set; see the integration checklist in the deliverable.)
 */
export function normalizePhoneE164(input: string): string {
  const trimmed = (input || "").replace(/\s+/g, "").replace(/^\+/, "")
  if (/^254\d{9}$/.test(trimmed)) return trimmed
  if (/^0\d{9}$/.test(trimmed)) return "254" + trimmed.slice(1)
  if (/^\d{9}$/.test(trimmed)) return "254" + trimmed
  return trimmed
}

/** Normalise an email for blind indexing (lowercase, trimmed). */
export function normalizeEmail(input: string): string {
  return (input || "").trim().toLowerCase()
}

/** The normaliser function for a spec, or `undefined` for none. */
export function normalizerFor(spec: PiiColumnSpec): ((value: string) => string) | undefined {
  if (spec.normalize === "phone-e164") return normalizePhoneE164
  if (spec.normalize === "email") return normalizeEmail
  return undefined
}

/** The blind-index kind of a column ("none" when it has no blind index). */
export function blindIndexKindFor(spec: PiiColumnSpec): BlindIndexKind | "none" {
  return spec.normalize ?? "none"
}

/** Every protected column of a table (i.e. everything except `plaintext`). */
export function specsForTable(table: string): PiiColumnSpec[] {
  return PII_COLUMNS.filter((spec) => spec.table === table && spec.mode !== "plaintext")
}

/** The blind-index sibling column of a table/column pair, if any. */
export function blindIndexColumnFor(table: string, column: string): string | undefined {
  const spec = PII_COLUMNS.find(
    (s) => s.table === table && s.column === column && s.blindIndexColumn,
  )
  return spec?.blindIndexColumn
}

/**
 * Compute the blind index of a plaintext value for a spec.
 * Returns `null` when the spec has no blind index.
 */
export function blindIndexForSpec(spec: PiiColumnSpec, plaintext: string): string | null {
  if (!spec.blindIndexColumn) return null
  return blindIndex(plaintext, { normalize: normalizerFor(spec) })
}

/* -------------------------------------------------------------------------- */
/* Row helpers                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * A non-enumerable marker attached to a decrypted row when it still holds
 * legacy plaintext values or ciphertext under a retired key id.
 */
export const PII_MIGRATION_FLAG = Symbol.for("bower.pii.migrationReport")

export interface PiiMigrationReport {
  /** Columns that still hold a legacy plaintext value (need the backfill). */
  needsMigration: string[]
  /** Columns whose ciphertext is not under the active key id (need rotation). */
  needsRotation: string[]
}

/**
 * Encrypt every protected column of a row, in place, and refresh the blind
 * index columns. Returns the same object.
 *
 * IDEMPOTENT: a value that is already an envelope is left exactly as it is
 * (it is not re-encrypted, so a double-encrypt cannot happen), and only a
 * missing blind index is filled in.
 *
 * Empty strings are left alone — "no value" must stay distinguishable from
 * "an encrypted empty string" for the UI.
 */
export function encryptRow<T extends Record<string, unknown>>(table: string, row: T): T {
  const target = row as Record<string, unknown>
  for (const spec of specsForTable(table)) {
    const current = target[spec.column]
    if (typeof current !== "string" || current === "") continue

    if (isEncryptedField(current)) {
      // Already encrypted: leave the ciphertext alone, but make sure the
      // sibling blind index exists (self-healing after a partial backfill).
      if (spec.mode === "blind-index" && spec.blindIndexColumn) {
        const existing = target[spec.blindIndexColumn]
        if (typeof existing !== "string" || existing === "") {
          const plaintext = decryptField(current, { context: spec.context })
          const idx = blindIndexForSpec(spec, plaintext as string)
          if (idx) target[spec.blindIndexColumn] = idx
        }
      }
      continue
    }

    target[spec.column] = encryptField(current, { context: spec.context })

    if (spec.mode === "blind-index" && spec.blindIndexColumn) {
      const idx = blindIndexForSpec(spec, current)
      if (idx) target[spec.blindIndexColumn] = idx
    }
  }
  return row
}

/**
 * Decrypt every protected column of a row, in place. The blind index columns
 * are left untouched (they are not secret — they are the index).
 *
 * BACKWARD COMPATIBLE: a legacy plaintext value is returned unchanged and
 * does NOT throw, so a half-migrated table keeps working during the migration
 * window. Such a row is flagged — see `decryptRowWithReport()` and the
 * non-enumerable `PII_MIGRATION_FLAG` property.
 *
 * A tampered ciphertext DOES throw: that is a corrupted or tampered row and
 * must never be silently returned as garbage. A value that carries a
 * registered key id but does not parse as a well-formed envelope is a CORRUPT
 * row and throws too — it is never reported as "needs migration", because
 * encrypting the corruption would make it permanent.
 */
export function decryptRow<T extends Record<string, unknown>>(table: string, row: T): T {
  const { report } = decryptRowWithReport(table, row)
  if (report.needsMigration.length > 0 || report.needsRotation.length > 0) {
    Object.defineProperty(row as object, PII_MIGRATION_FLAG, {
      value: report,
      enumerable: false,
      configurable: true,
      writable: true,
    })
  }
  return row
}

/**
 * Decrypt a row and report what still needs work:
 *   - `needsMigration` — columns that hold a legacy plaintext value;
 *   - `needsRotation`   — columns whose ciphertext is under a retired key id.
 */
export function decryptRowWithReport<T extends Record<string, unknown>>(
  table: string,
  row: T,
): { row: T; report: PiiMigrationReport } {
  const target = row as Record<string, unknown>
  const report: PiiMigrationReport = { needsMigration: [], needsRotation: [] }

  let activeKeyId: string | null = null
  try {
    activeKeyId = getKeyRegistry().activeKeyId
  } catch {
    // No key configured: the row cannot be decrypted at all. Leave it alone;
    // the caller (or the health check) reports the missing configuration.
    activeKeyId = null
  }

  for (const spec of specsForTable(table)) {
    const current = target[spec.column]
    if (typeof current !== "string" || current === "") continue

    if (!isEncryptedField(current)) {
      // A value that carries a registered key id but does not parse is a
      // CORRUPT row, not legacy plaintext. It must not be handed back as
      // data, and it must not be reported as "needs migration" — the
      // migration would encrypt the corruption and make it permanent.
      if (isCorruptEnvelope(current)) {
        throw new FieldEncryptionError(
          `Corrupt encrypted value in ${table}.${spec.column}: it carries a registered key id ` +
            `but is not a well-formed envelope. The row must be restored from a known-good copy ` +
            `before it can be read.`,
        )
      }
      // Legacy plaintext — read it back unchanged, but flag it.
      report.needsMigration.push(spec.column)
      continue
    }

    target[spec.column] = decryptField(current, { context: spec.context })

    const keyId = getEnvelopeKeyId(current)
    if (activeKeyId && keyId && keyId !== activeKeyId) {
      report.needsRotation.push(spec.column)
    }
  }

  return { row, report }
}

/**
 * Decrypt a row and report which columns would be re-encrypted under the
 * active key. Used by the rotation job (design §13.2).
 */
export function rotationPlanForRow<T extends Record<string, unknown>>(
  table: string,
  row: T,
): Array<{ column: string; reencrypted: string }> {
  const out: Array<{ column: string; reencrypted: string }> = []
  for (const spec of specsForTable(table)) {
    const current = row[spec.column]
    if (typeof current !== "string" || current === "") continue
    const res = decryptFieldWithRotation(current, { context: spec.context })
    if (res && res.reencrypted) out.push({ column: spec.column, reencrypted: res.reencrypted })
  }
  return out
}

/**
 * The migration report attached to a row by `decryptRow()`, if any.
 */
export function migrationReportFor<T extends Record<string, unknown>>(
  row: T,
): PiiMigrationReport | undefined {
  return (row as Record<symbol, unknown>)[PII_MIGRATION_FLAG] as PiiMigrationReport | undefined
}
