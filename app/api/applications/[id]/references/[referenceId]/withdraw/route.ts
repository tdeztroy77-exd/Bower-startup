import { dbError, errorResponse, successResponse, withAuth } from "@/lib/api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export const POST = withAuth(async (request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id) || !UUID_PATTERN.test(params.referenceId)) {
    return errorResponse("Invalid application or reference id", 400)
  }
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return errorResponse("Content-Type must be application/json", 415)
  }
  const rawBody = await request.text()
  if (Buffer.byteLength(rawBody, "utf8") > 2048) return errorResponse("Request body is too large", 413)

  let body: Record<string, unknown>
  try {
    const parsed = JSON.parse(rawBody)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return errorResponse("Invalid request body", 400)
    body = parsed as Record<string, unknown>
  } catch {
    return errorResponse("Invalid JSON request body", 400)
  }
  if (Object.keys(body).some((key) => key !== "scope")) return errorResponse("Request contains unsupported fields", 400)
  if (body.scope !== "applicant" && body.scope !== "referee") {
    return errorResponse("Withdrawal scope must be applicant or referee", 400)
  }

  const access = await supabase.rpc("application_has_permission", {
    p_application_id: params.id,
    p_permission: "manage_references",
  })
  if (access.error) return dbError("applications/reference-withdrawal-permission", access.error, 503)
  if (access.data !== true) return errorResponse("You do not have permission to record reference consent withdrawal.", 403)

  const { data, error } = await supabase.rpc("withdraw_application_reference_consent", {
    p_application_id: params.id,
    p_reference_id: params.referenceId,
    p_scope: body.scope,
  })
  if (error) {
    if (error.code === "42501") return errorResponse("You do not have permission to withdraw this reference consent.", 403)
    if (error.code === "23503") return errorResponse("Reference not found for this application", 404)
    if (error.code === "23514") return errorResponse("This reference consent cannot be withdrawn in its current state.", 409)
    if (error.code === "22023") return errorResponse("Invalid withdrawal request", 400)
    return dbError("applications/withdraw-reference-consent", error, 500)
  }
  return successResponse(data)
})
