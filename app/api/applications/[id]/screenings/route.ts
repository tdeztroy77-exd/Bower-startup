import { dbError, errorResponse, successResponse, withAuth } from "@/lib/api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const VERSION_PATTERN = /^[A-Za-z0-9._-]{1,80}$/
const METHODS = ["manual", "provider", "document_review"] as const

async function can(supabase: any, applicationId: string) {
  return supabase.rpc("application_has_permission", {
    p_application_id: applicationId,
    p_permission: "review_screening",
  })
}

export const GET = withAuth(async (_request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id)) return errorResponse("Invalid application id", 400)
  const access = await can(supabase, params.id)
  if (access.error) return dbError("applications/screenings-permission", access.error, 503)
  if (access.data !== true) return errorResponse("You do not have permission to review screening records.", 403)

  const { data, error } = await supabase
    .from("application_screenings")
    .select("id, applicant_id, screening_type, method, status, result_classification, consent_version, consented_at, requested_at, completed_at, created_at")
    .eq("application_id", params.id)
    .order("created_at", { ascending: false })
  if (error) return dbError("applications/list-screenings", error, 503)
  return successResponse({ data: data ?? [] })
})

export const POST = withAuth(async (request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id)) return errorResponse("Invalid application id", 400)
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
  const allowed = new Set(["applicant_id", "screening_type", "method", "consent", "consent_version", "consented_at", "consent_reference"])
  if (Object.keys(body).some((key) => !allowed.has(key))) return errorResponse("Request contains unsupported fields", 400)
  if (typeof body.applicant_id !== "string" || !UUID_PATTERN.test(body.applicant_id)) return errorResponse("A valid applicant_id is required", 400)
  if (typeof body.screening_type !== "string" || body.screening_type.trim().length < 1 || body.screening_type.trim().length > 80) return errorResponse("A valid screening_type is required", 400)
  if (typeof body.method !== "string" || !METHODS.includes(body.method as (typeof METHODS)[number])) return errorResponse("Invalid screening method", 400)
  if (body.consent !== true) return errorResponse("Applicant screening consent is required", 400)
  if (typeof body.consent_version !== "string" || !VERSION_PATTERN.test(body.consent_version)) return errorResponse("A valid consent_version is required", 400)
  if (typeof body.consented_at !== "string" || !Number.isFinite(Date.parse(body.consented_at)) || Date.parse(body.consented_at) > Date.now() || Date.now() - Date.parse(body.consented_at) > 365 * 24 * 60 * 60 * 1000) {
    return errorResponse("A valid past consent timestamp is required", 400)
  }
  if (body.consent_reference !== undefined && (typeof body.consent_reference !== "string" || body.consent_reference.length > 200)) {
    return errorResponse("Invalid consent reference", 400)
  }

  const access = await can(supabase, params.id)
  if (access.error) return dbError("applications/create-screening-permission", access.error, 503)
  if (access.data !== true) return errorResponse("You do not have permission to create screening records.", 403)

  const { data, error } = await supabase.rpc("create_application_screening", {
    p_application_id: params.id,
    p_applicant_id: body.applicant_id,
    p_screening_type: body.screening_type.trim(),
    p_method: body.method,
    p_consent_version: body.consent_version,
    p_consented_at: new Date(body.consented_at).toISOString(),
    p_consent_reference: typeof body.consent_reference === "string" ? body.consent_reference.trim() : null,
  })
  if (error) {
    if (error.code === "42501") return errorResponse("You do not have permission to create this screening record.", 403)
    if (error.code === "23503") return errorResponse("Application or applicant not found", 404)
    if (error.code === "23514") return errorResponse("Screening can only be requested during active application review.", 409)
    if (error.code === "22023") return errorResponse("Screening details are invalid", 400)
    return dbError("applications/create-screening", error, 500)
  }
  return successResponse(data, 201)
})
