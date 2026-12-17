import { FieldEncryptionError, encryptField } from "@/lib/crypto/field-encryption"
import { dbError, errorResponse, successResponse, withAuth } from "@/lib/api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export const PATCH = withAuth(async (request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id) || !UUID_PATTERN.test(params.documentId)) {
    return errorResponse("Invalid application or document id", 400)
  }
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return errorResponse("Content-Type must be application/json", 415)
  }
  const rawBody = await request.text()
  if (Buffer.byteLength(rawBody, "utf8") > 12_288) return errorResponse("Request body is too large", 413)

  let body: Record<string, unknown>
  try {
    const parsed = JSON.parse(rawBody)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return errorResponse("Invalid request body", 400)
    body = parsed as Record<string, unknown>
  } catch {
    return errorResponse("Invalid JSON request body", 400)
  }
  if (Object.keys(body).some((key) => !["review_status", "reviewer_note"].includes(key))) {
    return errorResponse("Request contains unsupported fields", 400)
  }
  if (typeof body.review_status !== "string" || !["accepted", "rejected"].includes(body.review_status)) {
    return errorResponse("Review status must be accepted or rejected", 400)
  }
  if (body.reviewer_note !== undefined && (typeof body.reviewer_note !== "string" || body.reviewer_note.length > 5000)) {
    return errorResponse("Reviewer note is invalid", 400)
  }

  const access = await supabase.rpc("application_has_permission", {
    p_application_id: params.id,
    p_permission: "manage_documents",
  })
  if (access.error) return dbError("applications/review-document-permission", access.error, 503)
  if (access.data !== true) return errorResponse("You do not have permission to review application documents.", 403)

  let noteCiphertext: string | null = null
  try {
    if (typeof body.reviewer_note === "string" && body.reviewer_note.trim()) {
      noteCiphertext = encryptField(body.reviewer_note.trim(), {
        context: "application_documents.reviewer_note_ciphertext",
      }) as string
    }
  } catch (error) {
    if (error instanceof FieldEncryptionError) return errorResponse("Document review encryption is not configured.", 503)
    return errorResponse("Reviewer note could not be secured.", 503)
  }

  const { data, error } = await supabase.rpc("review_application_document", {
    p_application_id: params.id,
    p_document_id: params.documentId,
    p_review_status: body.review_status,
    p_reviewer_note_ciphertext: noteCiphertext,
  })
  if (error) {
    if (error.code === "42501") return errorResponse("You do not have permission to review this document.", 403)
    if (error.code === "23503") return errorResponse("Document not found for this application", 404)
    if (error.code === "23514") return errorResponse("This document has already been reviewed.", 409)
    if (error.code === "22023") return errorResponse("Document review details are invalid", 400)
    return dbError("applications/review-document", error, 500)
  }
  return successResponse(data)
})
