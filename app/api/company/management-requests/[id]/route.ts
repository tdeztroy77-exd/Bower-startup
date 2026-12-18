import { withAuth, dbError, successResponse, errorResponse } from "@/lib/api"
import { CompanyAuthError, requireCompanyMember } from "@/lib/company/auth"

export const DELETE = withAuth(async (_request, { supabase, userId }, params) => {
  let context: Awaited<ReturnType<typeof requireCompanyMember>>
  try {
    context = await requireCompanyMember(supabase, userId)
  } catch (error) {
    if (error instanceof CompanyAuthError) return errorResponse(error.message, error.status)
    return dbError("app/api/company/management-requests/[id]/route.ts:workspace", error, 500)
  }

  if (!["admin", "manager"].includes(context.member.role)) {
    return errorResponse("Only company administrators and managers can withdraw requests", 403)
  }

  const { data, error } = await supabase
    .from("property_management_arrangements")
    .update({ status: "terminated", updated_at: new Date().toISOString() })
    .eq("id", params.id)
    .eq("company_id", context.company.id)
    .eq("created_by", userId)
    .eq("status", "pending")
    .select("id,status")
    .maybeSingle()

  if (error?.code === "42501") return errorResponse("Only the request creator can withdraw this pending request", 403)
  if (error) return dbError("app/api/company/management-requests/[id]/route.ts:withdraw", error, 400)
  if (!data) return errorResponse("Pending request not found", 404)
  return successResponse(data)
})
