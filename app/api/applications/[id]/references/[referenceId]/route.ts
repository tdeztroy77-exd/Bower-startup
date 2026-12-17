import { errorResponse, successResponse, withAuth } from "@/lib/api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const WITHDRAWAL_TYPES = ["applicant", "referee"] as const

export const PATCH = withAuth(async (request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id) || !UUID_PATTERN.test(params.referenceId)) {
    return errorResponse("Invalid application or reference id", 400)
  }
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
  if (Object.keys(body).length !== 1 || typeof body.withdrawal_type !== "string" ||
      !WITHDRAWAL_TYPES.includes(body.withdrawal_type as (typeof WITHDRAWAL_TYPES)[number])) {
    return errorResponse("Choose applicant or referee consent withdrawal", 400)
  }

  const permission = await supabase.rpc("application_has_permission", {
    p_application_id: params.id,
    p_permission: "manage_references",
  })
  if (permission.error) return errorResponse("Reference permissions could not be verified", 503)
  if (permission.data !== true) return errorResponse("You do not have permission to manage reference consent.", 403)

  const functionName = body.withdrawal_type === "applicant"
    ? "withdraw_application_reference_applicant_consent"
    : "withdraw_application_reference_referee_consent"
  const { data, error } = await supabase.rpc(functionName, {
    p_application_id: params.id,
    p_reference_id: params.referenceId,
  })
  if (error) {
    if (error.code === "42501") return errorResponse("You do not have permission to withdraw this consent.", 403)
    if (error.code === "23503") return errorResponse("Reference not found for this application", 404)
    if (error.code === "23514") return errorResponse("This referee has not granted consent.", 409)
    if (error.code === "22023") return errorResponse("Reference withdrawal details are invalid", 400)
    return errorResponse("Reference consent could not be withdrawn", 500)
  }
  return successResponse(data)
})
