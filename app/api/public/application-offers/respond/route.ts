import { createHash } from "node:crypto"
import { createServiceClient, isServiceRoleConfigured } from "@/lib/supabase/service"
import { errorResponse, successResponse } from "@/lib/api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/
const VERSION_PATTERN = /^[A-Za-z0-9._-]{1,80}$/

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
  if (Buffer.byteLength(rawBody, "utf8") > 4096) return errorResponse("Request body is too large", 413)
  let body: Record<string, unknown>
  try {
    const parsed = JSON.parse(rawBody)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return errorResponse("Invalid request body", 400)
    body = parsed as Record<string, unknown>
  } catch {
    return errorResponse("Invalid JSON request body", 400)
  }
  if (Object.keys(body).some((key) => !["token", "decision", "acceptance_consent_version"].includes(key))) {
    return errorResponse("Request contains unsupported fields", 400)
  }
  if (typeof body.token !== "string" || !TOKEN_PATTERN.test(body.token) ||
      typeof body.decision !== "string" || !["accept", "decline"].includes(body.decision)) {
    return errorResponse("Offer response is invalid or expired.", 410)
  }
  if (body.decision === "accept" &&
      (typeof body.acceptance_consent_version !== "string" || !VERSION_PATTERN.test(body.acceptance_consent_version))) {
    return errorResponse("Acceptance consent is required.", 400)
  }
  if (body.decision === "decline" && body.acceptance_consent_version !== undefined) {
    return errorResponse("A declined offer cannot include acceptance consent.", 400)
  }
  if (!isServiceRoleConfigured()) return errorResponse("Offer response service is not configured.", 503)
  const service = createServiceClient()
  if (!service) return errorResponse("Offer response service is not configured.", 503)

  const tokenHash = createHash("sha256").update(body.token).digest("hex")
  const { data, error } = await service.rpc("respond_to_application_offer", {
    p_token_hash: tokenHash,
    p_decision: body.decision,
    p_acceptance_consent_version: body.acceptance_consent_version ?? null,
  })
  if (error?.code === "23514") return errorResponse("The offer or unit reservation is no longer available.", 409)
  if (error) return errorResponse("Offer response could not be recorded.", 503)
  if (data?.ok !== true) {
    return errorResponse(data?.expired ? "This offer has expired." : "This offer link is invalid, expired or already used.", 410)
  }
  const response = successResponse({ status: data.status })
  response.headers.set("Cache-Control", "no-store, max-age=0")
  response.headers.set("Referrer-Policy", "no-referrer")
  return response
}
