import { dbError, errorResponse, successResponse, withAuth } from "@/lib/api"

type RouteParams = { id: string }

export const GET = withAuth(async (_request, { supabase }, params: RouteParams) => {
  const { data: allowed, error: accessError } = await supabase.rpc("can_manage_property_ownership", {
    target_property_id: params.id,
  })
  if (accessError) return dbError("app/api/properties/[id]/ownership-candidates/route.ts:access", accessError)
  if (allowed !== true) return errorResponse("You are not authorised to change legal ownership for this property", 403)

  const { data, error } = await supabase
    .from("contacts")
    .select("id, name, role, email, phone, company, party_type")
    .order("name", { ascending: true })

  if (error) return dbError("app/api/properties/[id]/ownership-candidates/route.ts:contacts", error)
  return successResponse(data ?? [])
})
