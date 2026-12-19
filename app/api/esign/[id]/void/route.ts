import { withAuth, successResponse, errorResponse, dbError } from "@/lib/api"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveDocumentWorkspace, DocumentWorkspaceError } from "@/lib/documents/workspace-context"

/** POST /api/esign/[id]/void — withdraw a live signing link. */
export const POST = withAuth<{ id: string }>(async (_request, { supabase, userId }, params) => {
  const service = createServiceClient()
  if (!service) return errorResponse("E-signature is not configured", 503)
  const { data: request, error: lookupError } = await service.from("esign_requests")
    .select("id, workspace_id, user_id, status")
    .eq("id", params.id).eq("user_id", userId).maybeSingle()
  if (lookupError) return dbError("esign void lookup", lookupError, 500)
  if (!request) return errorResponse("Signing request not found", 404)
  try {
    if (request.workspace_id) await resolveDocumentWorkspace(supabase, userId, request.workspace_id)
    const { data, error } = await service.from("esign_requests")
      .update({ status: "void", voided_at: new Date().toISOString() })
      .eq("id", params.id).eq("user_id", userId).in("status", ["sent", "viewed"])
      .select("id, status").maybeSingle()
    if (error) return dbError("esign void", error, 500)
    if (!data) return errorResponse("Signing request not found or already completed", 404)
    return successResponse(data)
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    throw error
  }
})
