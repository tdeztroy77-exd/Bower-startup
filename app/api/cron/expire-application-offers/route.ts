import { timingSafeEqual } from "node:crypto"
import { createServiceClient, isServiceRoleConfigured } from "@/lib/supabase/service"
import { errorResponse, successResponse } from "@/lib/api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return errorResponse("Offer expiry job is not configured.", 503)

  const authorization = request.headers.get("authorization") ?? ""
  const provided = authorization.startsWith("Bearer ") ? authorization.slice(7) : ""
  const expectedBytes = Buffer.from(secret)
  const providedBytes = Buffer.from(provided)
  if (providedBytes.length !== expectedBytes.length || !timingSafeEqual(providedBytes, expectedBytes)) {
    return errorResponse("Unauthorized.", 401)
  }

  if (!isServiceRoleConfigured()) return errorResponse("Offer expiry service is not configured.", 503)
  const service = createServiceClient()
  if (!service) return errorResponse("Offer expiry service is not configured.", 503)

  const { data, error } = await service.rpc("expire_stale_application_offers")
  if (error) return errorResponse("Expired offers could not be processed.", 503)

  const response = successResponse({ expired_count: Number(data ?? 0) })
  response.headers.set("Cache-Control", "no-store, max-age=0")
  return response
}
