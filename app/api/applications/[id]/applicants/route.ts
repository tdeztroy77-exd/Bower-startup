import { FieldEncryptionError, decryptField, encryptField } from "@/lib/crypto/field-encryption"
import {
  dbError,
  errorResponse,
  successResponse,
  withAuth,
} from "@/lib/api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"

const APPLICANT_ROLES = ["primary", "co_applicant", "guarantor"] as const
const APPLICANT_KINDS = ["individual", "organisation"] as const
const TOP_LEVEL_FIELDS = new Set([
  "applicant_role",
  "applicant_kind",
  "identity",
  "consent",
  "consent_version",
])
const IDENTITY_FIELDS: Record<(typeof APPLICANT_KINDS)[number], Set<string>> = {
  individual: new Set([
    "legal_name",
    "preferred_name",
    "email",
    "phone",
    "date_of_birth",
    "national_id",
    "residential_address",
    "occupation",
    "employer",
  ]),
  organisation: new Set([
    "organisation_name",
    "registration_number",
    "contact_person_name",
    "email",
    "phone",
    "registered_address",
  ]),
}
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function isRealDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function cleanIdentity(value: unknown, kind: (typeof APPLICANT_KINDS)[number]) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const input = value as Record<string, unknown>
  if (Object.keys(input).some((key) => !IDENTITY_FIELDS[kind].has(key))) return null

  const output: Record<string, string> = {}
  for (const [key, raw] of Object.entries(input)) {
    if (typeof raw !== "string") return null
    const cleaned = raw.trim()
    if (cleaned.length > 2000) return null
    if (cleaned) output[key] = cleaned
  }

  const requiredName = kind === "individual" ? "legal_name" : "organisation_name"
  if (!output[requiredName]) return null
  if (!output.email && !output.phone) return null
  if (output.email && (output.email.length > 254 || !EMAIL_PATTERN.test(output.email))) return null
  if (output.phone && output.phone.length > 40) return null
  if (output.date_of_birth && !isRealDate(output.date_of_birth)) return null
  return output
}

/**
 * Applicant register metadata is always returned; encrypted identity is
 * decrypted only for users with view_private_data and only while consent remains active.
 */
export const GET = withAuth(async (_request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id)) return errorResponse("Invalid application id", 400)

  const access = await supabase.rpc("application_has_permission", {
    p_application_id: params.id,
    p_permission: "view_private_data",
  })
  if (access.error) return dbError("applications/applicants-private-permission", access.error, 503)
  const canViewPrivate = access.data === true
  const columns = canViewPrivate
    ? "id, applicant_role, applicant_kind, consent_version, consented_at, consent_withdrawn_at, submitted_at, created_at, identity_payload_ciphertext"
    : "id, applicant_role, applicant_kind, consent_version, consented_at, consent_withdrawn_at, submitted_at, created_at"

  const { data, error } = await supabase
    .from("application_applicants")
    .select(columns)
    .eq("application_id", params.id)
    .order("created_at", { ascending: true })

  if (error) return dbError("applications/list-applicants", error, 503)
  try {
    const visible = (data ?? []).map((row: Record<string, any>) => ({
      id: row.id,
      applicant_role: row.applicant_role,
      applicant_kind: row.applicant_kind,
      consent_version: row.consent_version,
      consented_at: row.consented_at,
      consent_withdrawn_at: row.consent_withdrawn_at,
      submitted_at: row.submitted_at,
      created_at: row.created_at,
      identity: canViewPrivate && !row.consent_withdrawn_at && row.identity_payload_ciphertext
        ? JSON.parse(decryptField(row.identity_payload_ciphertext, { context: "application_applicants.identity_payload_ciphertext" }))
        : null,
    }))
    const response = successResponse({ data: visible, private_data_visible: canViewPrivate })
    response.headers.set("Cache-Control", "no-store, max-age=0")
    return response
  } catch (error) {
    if (error instanceof FieldEncryptionError) return errorResponse("Applicant details cannot be decrypted with the configured encryption keys.", 503)
    return errorResponse("Applicant details could not be read securely.", 503)
  }
})

/**
 * Adds an applicant to a draft. PII is encrypted before it reaches Postgres;
 * the RPC receives ciphertext only and appends a non-sensitive audit event.
 */
export const POST = withAuth(async (request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id)) return errorResponse("Invalid application id", 400)

  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return errorResponse("Content-Type must be application/json", 415)
  }

  const rawBody = await request.text()
  if (Buffer.byteLength(rawBody, "utf8") > 24_576) {
    return errorResponse("Request body is too large", 413)
  }

  let body: Record<string, unknown>
  try {
    const parsed = JSON.parse(rawBody)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return errorResponse("Invalid request body", 400)
    }
    body = parsed as Record<string, unknown>
  } catch {
    return errorResponse("Invalid JSON request body", 400)
  }

  if (Object.keys(body).some((key) => !TOP_LEVEL_FIELDS.has(key))) {
    return errorResponse("Request contains unsupported fields", 400)
  }

  const role = body.applicant_role ?? "primary"
  const kind = body.applicant_kind ?? "individual"
  if (typeof role !== "string" || !APPLICANT_ROLES.includes(role as (typeof APPLICANT_ROLES)[number])) {
    return errorResponse("Invalid applicant role", 400)
  }
  if (typeof kind !== "string" || !APPLICANT_KINDS.includes(kind as (typeof APPLICANT_KINDS)[number])) {
    return errorResponse("Invalid applicant kind", 400)
  }
  if (body.consent !== true) {
    return errorResponse("Applicant consent is required before identity details can be recorded", 400)
  }
  if (typeof body.consent_version !== "string" || !/^[A-Za-z0-9._-]{1,80}$/.test(body.consent_version)) {
    return errorResponse("A valid consent_version is required", 400)
  }

  const identity = cleanIdentity(body.identity, kind as (typeof APPLICANT_KINDS)[number])
  if (!identity) {
    return errorResponse("Applicant identity details are incomplete or invalid", 400)
  }

  let ciphertext: string
  try {
    ciphertext = encryptField(JSON.stringify(identity), {
      context: "application_applicants.identity_payload",
    }) as string
  } catch (error) {
    if (error instanceof FieldEncryptionError) {
      return errorResponse("Secure applicant intake is not configured. No identity details were saved.", 503)
    }
    return errorResponse("Applicant identity could not be secured. No details were saved.", 503)
  }

  const { data, error } = await supabase.rpc("add_rental_application_applicant", {
    p_application_id: params.id,
    p_applicant_role: role,
    p_applicant_kind: kind,
    p_identity_payload_ciphertext: ciphertext,
    p_consent_version: body.consent_version,
  })

  if (error) {
    if (error.code === "42501") {
      return errorResponse("You do not have permission to add an applicant to this application.", 403)
    }
    if (error.code === "23503") return errorResponse("Application not found", 404)
    if (error.code === "23514" || error.code === "22023") {
      return errorResponse("Applicants can only be added to a valid draft application.", 409)
    }
    if (error.code === "23505") {
      return errorResponse("This application already has a primary applicant.", 409)
    }
    return dbError("applications/add-applicant", error, 500)
  }

  return successResponse(data, 201)
})
