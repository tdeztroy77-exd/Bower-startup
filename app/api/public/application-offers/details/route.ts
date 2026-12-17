import { createHash } from "node:crypto"
import { FieldEncryptionError, decryptField } from "@/lib/crypto/field-encryption"
import { createServiceClient, isServiceRoleConfigured } from "@/lib/supabase/service"
import { errorResponse, successResponse } from "@/lib/api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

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
  if (Object.keys(body).length !== 1 || typeof body.token !== "string" || !TOKEN_PATTERN.test(body.token)) {
    return errorResponse("Offer link is invalid or expired.", 410)
  }
  if (!isServiceRoleConfigured()) return errorResponse("Offer response service is not configured.", 503)
  const service = createServiceClient()
  if (!service) return errorResponse("Offer response service is not configured.", 503)

  const tokenHash = createHash("sha256").update(body.token).digest("hex")
  const { data, error } = await service.rpc("get_application_offer_public_details", { p_token_hash: tokenHash })
  if (error) return errorResponse("Offer details could not be retrieved.", 503)
  if (data?.ok !== true || typeof data.terms_ciphertext !== "string") {
    return errorResponse("This offer link is invalid, expired or already used.", 410)
  }

  try {
    const terms = JSON.parse(decryptField(data.terms_ciphertext, {
      context: "application_offers.terms_ciphertext",
    }))
    const { terms_ciphertext: _ciphertext, ok: _ok, ...safe } = data
    const response = successResponse({ ...safe, terms })
    response.headers.set("Cache-Control", "no-store, max-age=0")
    response.headers.set("Referrer-Policy", "no-referrer")
    return response
  } catch (error) {
    if (error instanceof FieldEncryptionError) return errorResponse("Offer terms cannot be decrypted. Secure storage is not configured.", 503)
    return errorResponse("Offer terms are unavailable.", 503)
  }
}
