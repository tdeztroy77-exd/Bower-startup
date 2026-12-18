import { dbError, errorResponse, successResponse, withAuth } from "@/lib/api"

type RouteParams = { id: string }

export const GET = withAuth(async (_request, { supabase }, params: RouteParams) => {
  const { data: allowed, error: accessError } = await supabase.rpc("can_manage_property_ownership", {
    target_property_id: params.id,
  })
  if (accessError) return dbError("app/api/properties/[id]/ownership-transfers/route.ts:access", accessError)
  if (allowed !== true) return errorResponse("You are not authorised to view legal ownership transfer history for this property", 403)

  const { data, error } = await supabase
    .from("property_ownership_transfers")
    .select("id, property_id, effective_date, reference, reason, notes, evidence_document_id, previous_owners, new_owners, recorded_by, recorded_at")
    .eq("property_id", params.id)
    .order("effective_date", { ascending: false })
    .order("recorded_at", { ascending: false })

  if (error) return dbError("app/api/properties/[id]/ownership-transfers/route.ts:list", error)
  return successResponse(data ?? [])
})

export const POST = withAuth(async (request, { supabase }, params: RouteParams) => {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return errorResponse("A complete new owner allocation is required", 400)
  }
  if (!Array.isArray(body.new_owners) || body.new_owners.length < 1 || body.new_owners.length > 50) {
    return errorResponse("Provide between 1 and 50 new legal owners", 400)
  }
  if (typeof body.effective_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.effective_date)) {
    return errorResponse("A valid effective date is required", 400)
  }
  if (typeof body.reason !== "string" || !body.reason.trim()) {
    return errorResponse("A reason for the ownership transfer is required", 400)
  }

  const { data, error } = await supabase.rpc("record_property_ownership_transfer", {
    p_property_id: params.id,
    p_effective_date: body.effective_date,
    p_new_owners: body.new_owners,
    p_reason: body.reason.trim(),
    p_reference: typeof body.reference === "string" ? body.reference.trim() || null : null,
    p_notes: typeof body.notes === "string" ? body.notes.trim() || null : null,
    p_evidence_document_id: typeof body.evidence_document_id === "string" ? body.evidence_document_id : null,
  })

  if (error?.code === "42501") return errorResponse("You are not authorised to record a legal ownership transfer for this property", 403)
  if (error?.code === "23505") return errorResponse("That transfer reference has already been recorded for this property", 409)
  if (error?.code === "23514") return errorResponse("The new ownership allocation must contain unique owners whose shares total exactly 100%", 400)
  if (error?.code === "22023") return errorResponse("A transfer must have a valid date no later than today, a reason and between 1 and 50 owners", 400)
  if (error?.code === "23503") return errorResponse("The selected owner or supporting document could not be linked to this property", 400)
  if (error?.code === "P0002") return errorResponse("Property not found", 404)
  if (error) return dbError("app/api/properties/[id]/ownership-transfers/route.ts:record", error, 400)
  return successResponse(data, 201)
})
