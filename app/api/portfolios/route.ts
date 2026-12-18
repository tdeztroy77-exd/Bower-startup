import { dbError, errorResponse, successResponse, withAuth } from "@/lib/api"

export const GET = withAuth(async (_request, { supabase }) => {
  const { data, error } = await supabase
    .from("property_portfolios")
    .select("id, company_id, created_by, name, description, status, created_at, updated_at, company:companies(id, name), properties:property_portfolio_properties(id, property_id, created_at, property:properties(id, name, address, city, county, status, ownership_status, property_units(id, status)))")
    .order("created_at", { ascending: false })

  if (error) return dbError("app/api/portfolios/route.ts:list", error)
  return successResponse(data ?? [])
})

export const POST = withAuth(async (request, { supabase, userId }) => {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return errorResponse("A portfolio name is required", 400)
  }

  const name = typeof body.name === "string" ? body.name.trim() : ""
  const description = typeof body.description === "string" ? body.description.trim() : null
  const companyId = typeof body.company_id === "string" && body.company_id.trim() ? body.company_id.trim() : null

  if (!name || name.length > 120) {
    return errorResponse("Portfolio name must be between 1 and 120 characters", 400)
  }
  if (description && description.length > 2000) {
    return errorResponse("Portfolio description must be 2,000 characters or fewer", 400)
  }

  const { data, error } = await supabase
    .from("property_portfolios")
    .insert({ name, description: description || null, company_id: companyId, created_by: userId })
    .select("id, company_id, created_by, name, description, status, created_at, updated_at")
    .single()

  if (error?.code === "23505") {
    return errorResponse("A portfolio with that name already exists in this workspace", 409)
  }
  if (error?.code === "42501") {
    return errorResponse("You do not have permission to create a portfolio in this workspace", 403)
  }
  if (error) return dbError("app/api/portfolios/route.ts:create", error, 400)
  return successResponse(data, 201)
})
