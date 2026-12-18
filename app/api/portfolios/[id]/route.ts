import { dbError, errorResponse, successResponse, withAuth } from "@/lib/api"

type RouteParams = { id: string }

export const PATCH = withAuth(async (request, { supabase }, params: RouteParams) => {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return errorResponse("A valid portfolio update is required", 400)
  }

  const updates: Record<string, string | null> = {}
  if (Object.prototype.hasOwnProperty.call(body, "name")) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 120) {
      return errorResponse("Portfolio name must be between 1 and 120 characters", 400)
    }
    updates.name = body.name.trim()
  }
  if (Object.prototype.hasOwnProperty.call(body, "description")) {
    if (body.description !== null && (typeof body.description !== "string" || body.description.trim().length > 2000)) {
      return errorResponse("Portfolio description must be 2,000 characters or fewer", 400)
    }
    updates.description = typeof body.description === "string" ? body.description.trim() || null : null
  }
  if (Object.prototype.hasOwnProperty.call(body, "status")) {
    if (body.status !== "active" && body.status !== "archived") {
      return errorResponse("Portfolio status must be active or archived", 400)
    }
    updates.status = body.status
  }
  if (Object.keys(updates).length === 0) {
    return errorResponse("No supported portfolio fields were supplied", 400)
  }

  const { data, error } = await supabase
    .from("property_portfolios")
    .update(updates)
    .eq("id", params.id)
    .select("id, company_id, created_by, name, description, status, updated_at")
    .maybeSingle()

  if (error?.code === "23505") return errorResponse("A portfolio with that name already exists in this workspace", 409)
  if (error?.code === "42501") return errorResponse("You do not have permission to update this portfolio", 403)
  if (error) return dbError("app/api/portfolios/[id]/route.ts:update", error, 400)
  if (!data) return errorResponse("Portfolio not found or not accessible", 404)
  return successResponse(data)
})
