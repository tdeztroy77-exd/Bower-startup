import {
  dbError,
  errorResponse,
  successResponse,
  withAuth,
} from "@/lib/api"
import type { NextRequest } from "next/server"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const PERMISSIONS = [
  "view_private_data",
  "manage_references",
  "review_screening",
  "manage_documents",
  "manage_offers",
  "view_financial_terms",
  "make_decisions",
  "convert",
] as const

/** Safe application header and permission summary; private payloads are served separately. */
export const GET = withAuth(async (_request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id)) return errorResponse("Invalid application id", 400)

  const { data, error } = await supabase
    .from("rental_applications")
    .select("id, application_reference, status, source, property_id, unit_id, management_arrangement_id, requested_move_in_date, assigned_reviewer_id, submitted_at, decided_at, decision_reason_code, expires_at, converted_at, created_at, updated_at, property:properties(name,address,city,county,country), unit:property_units(unit_code,name,status)")
    .eq("id", params.id)
    .maybeSingle()

  if (error) return dbError("applications/detail", error, 503)
  if (!data) return errorResponse("Application not found", 404)

  const results = await Promise.all(PERMISSIONS.map((permission) =>
    supabase.rpc("application_has_permission", {
      p_application_id: params.id,
      p_permission: permission,
    })
  ))
  if (results.some((result) => result.error)) {
    return errorResponse("Application permissions could not be verified.", 503)
  }
  const permissions = Object.fromEntries(PERMISSIONS.map((permission, index) => [
    permission,
    results[index].data === true,
  ]))

  const response = successResponse({ ...data, permissions })
  response.headers.set("Cache-Control", "no-store, max-age=0")
  return response
})
