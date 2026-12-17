import {
  dbError,
  errorResponse,
  successResponse,
  withAuth,
} from "@/lib/api"
import type { NextRequest } from "next/server"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** Safe application workspace header; private applicant data is served separately. */
export const GET = withAuth(async (_request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id)) return errorResponse("Invalid application id", 400)

  const { data, error } = await supabase
    .from("rental_applications")
    .select("id, application_reference, status, source, property_id, unit_id, management_arrangement_id, requested_move_in_date, assigned_reviewer_id, submitted_at, decided_at, decision_reason_code, expires_at, converted_at, created_at, updated_at")
    .eq("id", params.id)
    .maybeSingle()

  if (error) return dbError("applications/detail", error, 503)
  if (!data) return errorResponse("Application not found", 404)
  return successResponse(data)
})
