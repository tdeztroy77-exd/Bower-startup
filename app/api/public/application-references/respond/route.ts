import { createHash } from "node:crypto"
import { FieldEncryptionError, encryptField } from "@/lib/crypto/field-encryption"
import { createServiceClient, isServiceRoleConfigured } from "@/lib/supabase/service"
import { errorResponse, successResponse, dbError } from "@/lib/api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/
const VERSION_PATTERN = /^[A-Za-z0-9._-]{1,80}$/
const RESPONSE_FIELDS = new Set([
  "relationship_confirmed",
  "relationship_duration",
  "payment_history",
  "tenancy_period",
  "reason_for_leaving",
  "additional_comments",
])

function isSameOrigin(request: NextRequest) {
  const host = request.headers.get("host")
  const candidate = request.headers.get("origin") || request.headers.get("referer")
  if (!host || !candidate) return false
  try {
    const url = new URL(candidate)
    return url.host === host && (url.protocol === "https:" || url.protocol === "http:")
  } catch {
    return false
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return errorResponse("Forbidden", 403)
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return errorResponse("Content-Type must be application/json", 415)
  }
  const rawBody = await request.text()
  if (Buffer.byteLength(rawBody, "utf8") > 16_384) return errorResponse("Request body is too large", 413)

  let body: Record<string, unknown>
  try {
    const parsed = JSON.parse(rawBody)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return errorResponse("Invalid request body", 400)
    body = parsed as Record<string, unknown>
  } catch {
    return errorResponse("Invalid JSON request body", 400)
  }
  if (Object.keys(body).some((key) => !["token", "consent", "consent_version", "response"].includes(key))) {
    return errorResponse("Request contains unsupported fields", 400)
  }
  if (typeof body.token !== "string" || !TOKEN_PATTERN.test(body.token)) {
    return errorResponse("Reference response link is invalid or expired.", 410)
  }
  if (typeof body.consent !== "boolean" || typeof body.consent_version !== "string" || !VERSION_PATTERN.test(body.consent_version)) {
    return errorResponse("A valid consent decision and consent version are required.", 400)
  }

  let responseCiphertext: string | null = null
  if (body.consent) {
    if (!body.response || typeof body.response !== "object" || Array.isArray(body.response)) {
      return errorResponse("A reference response is required when consent is granted.", 400)
    }
    const input = body.response as Record<string, unknown>
    if (Object.keys(input).some((key) => !RESPONSE_FIELDS.has(key))) {
      return errorResponse("Reference response contains unsupported fields", 400)
    }
    if (typeof input.relationship_confirmed !== "boolean") {
      return errorResponse("Please confirm whether the relationship is accurate.", 400)
    }
    if (input.payment_history !== undefined && input.payment_history !== "" && !["on_time", "late", "unknown", "not_applicable"].includes(String(input.payment_history))) {
      return errorResponse("Invalid payment history selection.", 400)
    }
    const clean: Record<string, string | boolean> = { relationship_confirmed: input.relationship_confirmed as boolean }
    for (const key of ["relationship_duration", "payment_history", "tenancy_period", "reason_for_leaving", "additional_comments"]) {
      const value = input[key]
      if (value === undefined) continue
      if (typeof value !== "string") return errorResponse("Reference response fields must be text.", 400)
      const cleaned = value.trim()
      if (cleaned.length > 2000) return errorResponse("Reference response field is too long.", 400)
      if (cleaned) clean[key] = cleaned
    }
    try {
      responseCiphertext = encryptField(JSON.stringify(clean), {
        context: "application_references.response_payload_ciphertext",
      }) as string
    } catch (error) {
      if (error instanceof FieldEncryptionError) return errorResponse("Secure reference responses are not configured.", 503)
      return errorResponse("Reference response could not be secured.", 503)
    }
  } else if (body.response !== undefined && body.response !== null) {
    return errorResponse("A declined reference must not include response details.", 400)
  }

  if (!isServiceRoleConfigured()) return errorResponse("Reference response service is not configured.", 503)
  const service = createServiceClient()
  if (!service) return errorResponse("Reference response service is not configured.", 503)

  const tokenHash = createHash("sha256").update(body.token).digest("hex")
  const { data, error } = await service.rpc("submit_application_reference_response", {
    p_token_hash: tokenHash,
    p_consent_granted: body.consent,
    p_consent_version: body.consent_version,
    p_response_payload_ciphertext: responseCiphertext,
  })
  if (error) return dbError("public/reference-response", error, 503)
  if (data?.ok !== true) return errorResponse("Reference response link is invalid, expired or already used.", 410)
  const response = successResponse({ status: data.status })
  response.headers.set("Cache-Control", "no-store, max-age=0")
  return response
}
