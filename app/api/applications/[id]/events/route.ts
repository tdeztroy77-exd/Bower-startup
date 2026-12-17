import {
  dbError,
  errorResponse,
  successResponse,
  withAuth,
} from "@/lib/api"
import type { NextRequest } from "next/server"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** Chronological audit timeline; event rows are append-only and RLS-scoped. */
export const GET = withAuth(async (request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id)) return errorResponse("Invalid application id", 400)

  const { searchParams } = new URL(request.url)
  const page = Number(searchParams.get("page") || "1")
  const pageSize = Number(searchParams.get("page_size") || "50")
  if (!Number.isInteger(page) || page < 1 || page > 10_000) {
    return errorResponse("Invalid page", 400)
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return errorResponse("Page size must be between 1 and 100", 400)
  }

  const { data, error, count } = await supabase
    .from("application_events")
    .select("id, actor_type, event_type, from_status, to_status, reason_code, safe_metadata, created_at", { count: "exact" })
    .eq("application_id", params.id)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .range((page - 1) * pageSize, page * pageSize - 1)

  if (error) return dbError("applications/events", error, 503)
  const response = successResponse({ data: data ?? [], page, page_size: pageSize, total: count ?? 0 })
  response.headers.set("Cache-Control", "no-store, max-age=0")
  return response
})
