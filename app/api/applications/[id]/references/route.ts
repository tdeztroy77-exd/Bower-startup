import { createHash, randomBytes } from "node:crypto"
import { FieldEncryptionError, decryptField, encryptField } from "@/lib/crypto/field-encryption"
import { dbError, errorResponse, successResponse, withAuth } from "@/lib/api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const CONSENT_VERSION_PATTERN = /^[A-Za-z0-9._-]{1,80}$/
const CONTACT_FIELDS = new Set(["full_name", "email", "phone", "organisation", "position"])
const TOP_LEVEL_FIELDS = new Set([
  "applicant_id", "relationship", "contact",
  "applicant_contact_consent", "applicant_consent_version", "applicant_consented_at",
])
const APP_URL = "https://v0-bower-startup.vercel.app"

function parseEncryptedJson(value: string | null, context: string) {
  if (!value) return null
  const plaintext = decryptField(value, { context })
  if (!plaintext) return null
  return JSON.parse(plaintext) as Record<string, unknown>
}

async function permission(supabase: any, applicationId: string, permissionName: string) {
  const { data, error } = await supabase.rpc("application_has_permission", {
    p_application_id: applicationId,
    p_permission: permissionName,
  })
  return { allowed: data === true, error }
}

export const GET = withAuth(async (_request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id)) return errorResponse("Invalid application id", 400)
  const [privateAccess, manageAccess] = await Promise.all([
    permission(supabase, params.id, "view_private_data"),
    permission(supabase, params.id, "manage_references"),
  ])
  if (privateAccess.error) return dbError("applications/references-private-permission", privateAccess.error, 503)
  if (manageAccess.error) return dbError("applications/references-manage-permission", manageAccess.error, 503)
  if (!privateAccess.allowed && !manageAccess.allowed) {
    return errorResponse("You do not have permission to view application references.", 403)
  }

  const { data, error } = await supabase
    .from("application_references")
    .select("id, applicant_id, relationship, status, referee_consent_status, applicant_consent_version, applicant_consented_at, applicant_consent_withdrawn_at, referee_consent_version, referee_consented_at, referee_consent_withdrawn_at, requested_at, responded_at, created_at, contact_payload_ciphertext, response_payload_ciphertext")
    .eq("application_id", params.id)
    .order("created_at", { ascending: false })

  if (error) return dbError("applications/list-references", error, 503)

  try {
    const references = (data ?? []).map((row: Record<string, any>) => ({
      id: row.id,
      applicant_id: row.applicant_id,
      relationship: row.relationship,
      status: row.status,
      referee_consent_status: row.referee_consent_status,
      applicant_consent_version: row.applicant_consent_version,
      applicant_consented_at: row.applicant_consented_at,
      applicant_consent_withdrawn_at: row.applicant_consent_withdrawn_at,
      referee_consent_version: row.referee_consent_version,
      referee_consented_at: row.referee_consented_at,
      referee_consent_withdrawn_at: row.referee_consent_withdrawn_at,
      requested_at: row.requested_at,
      responded_at: row.responded_at,
      created_at: row.created_at,
      contact: row.applicant_consent_withdrawn_at ? null : parseEncryptedJson(row.contact_payload_ciphertext, "application_references.contact_payload_ciphertext"),
      response: row.referee_consent_status === "granted" && !row.referee_consent_withdrawn_at && !row.applicant_consent_withdrawn_at
        ? parseEncryptedJson(row.response_payload_ciphertext, "application_references.response_payload_ciphertext")
        : null,
    }))
    return successResponse({ data: references })
  } catch (error) {
    if (error instanceof FieldEncryptionError) {
      return errorResponse("Reference details cannot be decrypted with the configured encryption keys.", 503)
    }
    return errorResponse("Reference details could not be read securely.", 503)
  }
})

export const POST = withAuth(async (request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id)) return errorResponse("Invalid application id", 400)
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return errorResponse("Content-Type must be application/json", 415)
  }
  const rawBody = await request.text()
  if (Buffer.byteLength(rawBody, "utf8") > 24_576) return errorResponse("Request body is too large", 413)

  let body: Record<string, unknown>
  try {
    const parsed = JSON.parse(rawBody)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return errorResponse("Invalid request body", 400)
    body = parsed as Record<string, unknown>
  } catch {
    return errorResponse("Invalid JSON request body", 400)
  }
  if (Object.keys(body).some((key) => !TOP_LEVEL_FIELDS.has(key))) {
    return errorResponse("Request contains unsupported fields", 400)
  }
  if (typeof body.applicant_id !== "string" || !UUID_PATTERN.test(body.applicant_id)) {
    return errorResponse("A valid applicant_id is required", 400)
  }
  if (typeof body.relationship !== "string" || body.relationship.trim().length < 1 || body.relationship.trim().length > 80) {
    return errorResponse("A valid reference relationship is required", 400)
  }
  if (body.applicant_contact_consent !== true) {
    return errorResponse("The applicant's consent to contact this reference is required.", 400)
  }
  if (typeof body.applicant_consent_version !== "string" || !CONSENT_VERSION_PATTERN.test(body.applicant_consent_version)) {
    return errorResponse("A valid applicant_consent_version is required", 400)
  }
  if (typeof body.applicant_consented_at !== "string" || !Number.isFinite(Date.parse(body.applicant_consented_at)) || Date.parse(body.applicant_consented_at) > Date.now() || Date.now() - Date.parse(body.applicant_consented_at) > 365 * 24 * 60 * 60 * 1000) {
    return errorResponse("A valid past applicant consent timestamp is required", 400)
  }
  if (!body.contact || typeof body.contact !== "object" || Array.isArray(body.contact)) {
    return errorResponse("Reference contact details are required", 400)
  }
  const input = body.contact as Record<string, unknown>
  if (Object.keys(input).some((key) => !CONTACT_FIELDS.has(key))) {
    return errorResponse("Reference contact contains unsupported fields", 400)
  }
  const contact: Record<string, string> = {}
  for (const [key, value] of Object.entries(input)) {
    if (typeof value !== "string") return errorResponse("Reference contact fields must be text", 400)
    const cleaned = value.trim()
    if (cleaned.length > 1000) return errorResponse("Reference contact field is too long", 400)
    if (cleaned) contact[key] = cleaned
  }
  if (!contact.full_name || (!contact.email && !contact.phone)) {
    return errorResponse("A reference name and at least one contact method are required", 400)
  }
  if (contact.email && (contact.email.length > 254 || !EMAIL_PATTERN.test(contact.email))) {
    return errorResponse("Reference email is invalid", 400)
  }
  if (contact.phone && contact.phone.length > 40) return errorResponse("Reference phone is invalid", 400)

  const access = await permission(supabase, params.id, "manage_references")
  if (access.error) return dbError("applications/create-reference-permission", access.error, 503)
  if (!access.allowed) return errorResponse("You do not have permission to request references.", 403)

  let contactCiphertext: string
  try {
    contactCiphertext = encryptField(JSON.stringify(contact), {
      context: "application_references.contact_payload_ciphertext",
    }) as string
  } catch (error) {
    if (error instanceof FieldEncryptionError) {
      return errorResponse("Reference encryption is not configured. No contact details were saved.", 503)
    }
    return errorResponse("Reference contact details could not be secured.", 503)
  }

  const rawToken = randomBytes(32).toString("base64url")
  const tokenHash = createHash("sha256").update(rawToken).digest("hex")
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()

  const { data, error } = await supabase.rpc("create_application_reference_request", {
    p_application_id: params.id,
    p_applicant_id: body.applicant_id,
    p_relationship: body.relationship.trim(),
    p_contact_payload_ciphertext: contactCiphertext,
    p_applicant_consent_version: body.applicant_consent_version,
    p_applicant_consented_at: new Date(body.applicant_consented_at).toISOString(),
    p_response_token_hash: tokenHash,
    p_token_expires_at: expiresAt,
  })

  if (error) {
    if (error.code === "42501") return errorResponse("You do not have permission to request this reference.", 403)
    if (error.code === "23503") return errorResponse("Application or applicant not found", 404)
    if (error.code === "23514") return errorResponse("References can only be requested during active application review.", 409)
    if (error.code === "22023") return errorResponse("Reference request details are invalid", 400)
    if (error.code === "23505") return errorResponse("A reference request already exists for this operation.", 409)
    return dbError("applications/create-reference", error, 500)
  }

  const referenceId = data?.reference_id
  const responseUrl = new URL("/reference/respond", APP_URL)
  responseUrl.searchParams.set("token", rawToken)
  return successResponse({
    reference_id: referenceId,
    response_url: responseUrl.toString(),
    token_expires_at: data?.token_expires_at ?? expiresAt,
    token_shown_once: true,
  }, 201)
})
