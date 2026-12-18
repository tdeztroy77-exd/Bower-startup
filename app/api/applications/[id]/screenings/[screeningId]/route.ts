import { FieldEncryptionError, encryptField } from "@/lib/crypto/field-encryption"
import { dbError, errorResponse, successResponse, withAuth } from "@/lib/api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const CLASSIFICATIONS = ["clear", "review", "not_clear", "inconclusive"] as const
const STATUSES = ["completed", "unable_to_complete", "cancelled"] as const

export const PATCH = withAuth(async (request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id) || !UUID_PATTERN.test(params.screeningId)) {
    return errorResponse("Invalid application or screening id", 400)
  }
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return errorResponse("Content-Type must be application/json", 415)
  }
  const rawBody = await request.text()
  if (Buffer.byteLength(rawBody, "utf8") > 32_768) return errorResponse("Request body is too large", 413)
  let body: Record<string, unknown>
  try {
    const parsed = JSON.parse(rawBody)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return errorResponse("Invalid request body", 400)
    body = parsed as Record<string, unknown>
  } catch {
    return errorResponse("Invalid JSON request body", 400)
  }
  const allowed = new Set(["action", "status", "result_classification", "result", "reviewer_note"])
  if (Object.keys(body).some((key) => !allowed.has(key))) return errorResponse("Request contains unsupported fields", 400)

  if (body.action === "withdraw_consent") {
    if (Object.keys(body).length !== 1) return errorResponse("Consent withdrawal cannot include screening result fields", 400)
    const { data, error } = await supabase.rpc("withdraw_application_screening_consent", {
      p_application_id: params.id,
      p_screening_id: params.screeningId,
    })
    if (error) {
      if (error.code === "42501") return errorResponse("You do not have permission to withdraw screening consent.", 403)
      if (error.code === "23503") return errorResponse("Screening record not found for this application", 404)
      if (error.code === "22023") return errorResponse("Screening consent withdrawal is invalid", 400)
      return dbError("applications/withdraw-screening-consent", error, 500)
    }
    return successResponse(data)
  }
  if (body.action !== undefined) return errorResponse("Unsupported screening action", 400)
  if (typeof body.status !== "string" || !STATUSES.includes(body.status as (typeof STATUSES)[number])) return errorResponse("Invalid screening status", 400)
  if (body.status === "completed" && (typeof body.result_classification !== "string" || !CLASSIFICATIONS.includes(body.result_classification as (typeof CLASSIFICATIONS)[number]))) {
    return errorResponse("A valid result classification is required to complete screening.", 400)
  }
  if (body.result_classification !== undefined && body.result_classification !== null &&
      (typeof body.result_classification !== "string" || !CLASSIFICATIONS.includes(body.result_classification as (typeof CLASSIFICATIONS)[number]))) {
    return errorResponse("Invalid result classification", 400)
  }
  if (body.result !== undefined && (!body.result || typeof body.result !== "object" || Array.isArray(body.result))) {
    return errorResponse("Screening result must be an object", 400)
  }
  if (body.reviewer_note !== undefined && (typeof body.reviewer_note !== "string" || body.reviewer_note.length > 5000)) {
    return errorResponse("Reviewer note is invalid", 400)
  }

  let resultCiphertext: string | null = null
  let noteCiphertext: string | null = null
  try {
    if (body.result !== undefined) {
      resultCiphertext = encryptField(JSON.stringify(body.result), {
        context: "application_screenings.result_payload_ciphertext",
      }) as string
    }
    if (typeof body.reviewer_note === "string" && body.reviewer_note.trim()) {
      noteCiphertext = encryptField(body.reviewer_note.trim(), {
        context: "application_screenings.reviewer_note_ciphertext",
      }) as string
    }
  } catch (error) {
    if (error instanceof FieldEncryptionError) return errorResponse("Screening encryption is not configured. No result was saved.", 503)
    return errorResponse("Screening result could not be secured.", 503)
  }

  const { data: targetScreening, error: targetError } = await supabase
    .from("application_screenings")
    .select("id")
    .eq("id", params.screeningId)
    .eq("application_id", params.id)
    .maybeSingle()
  if (targetError) return dbError("applications/screening-target", targetError, 503)
  if (!targetScreening) return errorResponse("Screening record not found for this application", 404)

  if (resultCiphertext && Buffer.byteLength(resultCiphertext, "utf8") > 30_000) {
    return errorResponse("Encrypted screening result is too large", 413)
  }

  const { data, error } = await supabase.rpc("complete_application_screening", {
    p_screening_id: params.screeningId,
    p_status: body.status,
    p_result_classification: body.result_classification ?? null,
    p_result_payload_ciphertext: resultCiphertext,
    p_reviewer_note_ciphertext: noteCiphertext,
  })
  if (error) {
    if (error.code === "42501") return errorResponse("You do not have permission to update this screening record.", 403)
    if (error.code === "23503") return errorResponse("Screening record not found", 404)
    if (error.code === "23514") return errorResponse("This screening record is already final or cannot be updated.", 409)
    if (error.code === "22023") return errorResponse("Screening result is invalid", 400)
    return dbError("applications/complete-screening", error, 500)
  }
  return successResponse(data)
})
