import { errorResponse, successResponse, withAuth } from "@/lib/api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const TARGET_STATUSES = ["submitted", "in_review", "information_required", "screening", "rejected", "withdrawn"] as const

export const PATCH = withAuth(async (request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id)) return errorResponse("Invalid application id", 400)
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return errorResponse("Content-Type must be application/json", 415)
  }
  const rawBody = await request.text()
  if (Buffer.byteLength(rawBody, "utf8") > 4096) return errorResponse("Request body is too large", 413)

  let body: Record<string, unknown>
  try {
    const parsed = JSON.parse(rawBody)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return errorResponse("Invalid request body", 400)
    body = parsed as Record<string, unknown>
  } catch {
    return errorResponse("Invalid JSON request body", 400)
  }
  if (Object.keys(body).some((key) => !["to_status", "reason_code"].includes(key))) {
    return errorResponse("Request contains unsupported fields", 400)
  }
  if (typeof body.to_status !== "string" || !TARGET_STATUSES.includes(body.to_status as (typeof TARGET_STATUSES)[number])) {
    return errorResponse("Invalid application status transition.", 400)
  }
  if (body.reason_code !== undefined && typeof body.reason_code !== "string") {
    return errorResponse("Invalid reason code.", 400)
  }

  const permission = await supabase.rpc("application_has_permission", {
    p_application_id: params.id,
    p_permission: "make_decisions",
  })
  if (permission.error) return errorResponse("Application permissions could not be verified.", 503)
  if (permission.data !== true) return errorResponse("You do not have permission to make application decisions.", 403)

  const { data, error } = await supabase.rpc("transition_rental_application", {
    p_application_id: params.id,
    p_to_status: body.to_status,
    p_reason_code: body.reason_code ?? null,
  })
  if (error) {
    if (error.code === "42501") return errorResponse("You do not have permission to change this application.", 403)
    if (error.code === "23503") return errorResponse("Application not found.", 404)
    if (error.code === "23514") return errorResponse("This application cannot move to that status.", 409)
    if (error.code === "22023") return errorResponse("A valid decision reason is required.", 400)
    return errorResponse("Application status could not be changed.", 500)
  }
  return successResponse(data)
})
