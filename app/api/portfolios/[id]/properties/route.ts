import { dbError, errorResponse, successResponse, withAuth } from "@/lib/api"

type RouteParams = { id: string }

export const POST = withAuth(async (request, { supabase, userId }, params: RouteParams) => {
  const body = await request.json().catch(() => null)
  const propertyId = typeof body?.property_id === "string" ? body.property_id : ""
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(propertyId)) {
    return errorResponse("A valid property_id is required", 400)
  }

  const { data, error } = await supabase
    .from("property_portfolio_properties")
    .insert({ portfolio_id: params.id, property_id: propertyId, added_by: userId })
    .select("id, portfolio_id, property_id, added_by, created_at")
    .single()

  if (error?.code === "23505") return errorResponse("This property is already in the portfolio", 409)
  if (error?.code === "42501") return errorResponse("You do not have permission to add this property to the portfolio", 403)
  if (error) return dbError("app/api/portfolios/[id]/properties/route.ts:add", error, 400)
  return successResponse(data, 201)
})

export const DELETE = withAuth(async (request, { supabase }, params: RouteParams) => {
  const propertyId = new URL(request.url).searchParams.get("property_id") || ""
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(propertyId)) {
    return errorResponse("A valid property_id is required", 400)
  }

  const { data, error } = await supabase
    .from("property_portfolio_properties")
    .delete()
    .eq("portfolio_id", params.id)
    .eq("property_id", propertyId)
    .select("id")

  if (error?.code === "42501") return errorResponse("You do not have permission to remove this property from the portfolio", 403)
  if (error) return dbError("app/api/portfolios/[id]/properties/route.ts:remove", error, 400)
  if (!data?.length) return errorResponse("Portfolio property link not found", 404)
  return successResponse({ removed: true })
})
