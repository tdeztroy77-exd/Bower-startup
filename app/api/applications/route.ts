import {
  dbError,
  errorResponse,
  successResponse,
  withAuth,
} from "@/lib/api"
import type { NextRequest } from "next/server"

const APPLICATION_STATUSES = [
  "draft",
  "submitted",
  "in_review",
  "information_required",
  "screening",
  "offer_pending",
  "offer_accepted",
  "offer_declined",
  "rejected",
  "withdrawn",
  "expired",
  "converted",
] as const

const APPLICATION_SOURCES = [
  "staff",
  "public_link",
  "property_listing",
  "referral",
  "other",
] as const

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const CREATE_FIELDS = new Set([
  "property_id",
  "unit_id",
  "management_arrangement_id",
  "requested_move_in_date",
  "source",
  "assigned_reviewer_id",
])

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value)
}

function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

/**
 * Application inbox metadata only. Applicant identity, screening and document
 * payloads are deliberately served through separately permission-checked,
 * encryption-aware detail commands.
 */
export const GET = withAuth(async (request: NextRequest, { supabase }) => {
  const { searchParams } = new URL(request.url)
  const status = searchParams.get("status")
  const propertyId = searchParams.get("property_id")
  const unitId = searchParams.get("unit_id")
  const reviewerId = searchParams.get("reviewer_id")
  const page = Number(searchParams.get("page") || "1")
  const pageSize = Number(searchParams.get("page_size") || "25")

  if (status && !APPLICATION_STATUSES.includes(status as (typeof APPLICATION_STATUSES)[number])) {
    return errorResponse("Invalid application status filter", 400)
  }
  for (const [name, value] of [["property_id", propertyId], ["unit_id", unitId], ["reviewer_id", reviewerId]] as const) {
    if (value && !isUuid(value)) return errorResponse(`Invalid ${name} filter`, 400)
  }
  if (!Number.isInteger(page) || page < 1 || page > 10_000) {
    return errorResponse("Invalid page", 400)
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return errorResponse("Page size must be between 1 and 100", 400)
  }

  let query = supabase
    .from("rental_applications")
    .select(
      "id, application_reference, status, source, property_id, unit_id, requested_move_in_date, assigned_reviewer_id, submitted_at, created_at, updated_at, property:properties(name,address,city,county), unit:property_units(unit_code,name)",
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1)

  if (status) query = query.eq("status", status)
  if (propertyId) query = query.eq("property_id", propertyId)
  if (unitId) query = query.eq("unit_id", unitId)
  if (reviewerId) query = query.eq("assigned_reviewer_id", reviewerId)

  const { data, error, count } = await query
  if (error) return dbError("applications/list", error, 503)

  const response = successResponse({
    data: data ?? [],
    page,
    page_size: pageSize,
    total: count ?? 0,
  })
  response.headers.set("Cache-Control", "no-store, max-age=0")
  return response
})

/** Create an unsubmitted draft through the Firebase-authenticated SQL command. */
export const POST = withAuth(async (request: NextRequest, { supabase }) => {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return errorResponse("Content-Type must be application/json", 415)
  }

  const contentLength = Number(request.headers.get("content-length") || "0")
  if (contentLength > 16_384) return errorResponse("Request body is too large", 413)

  let body: Record<string, unknown>
  try {
    const parsed = await request.json()
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return errorResponse("Invalid request body", 400)
    }
    body = parsed as Record<string, unknown>
  } catch {
    return errorResponse("Invalid JSON request body", 400)
  }

  const unknownFields = Object.keys(body).filter((key) => !CREATE_FIELDS.has(key))
  if (unknownFields.length) {
    return errorResponse("Request contains unsupported fields", 400)
  }

  if (!isUuid(body.property_id)) {
    return errorResponse("A valid property_id is required", 400)
  }
  if (body.unit_id != null && !isUuid(body.unit_id)) {
    return errorResponse("unit_id must be a valid UUID", 400)
  }
  if (body.management_arrangement_id != null && !isUuid(body.management_arrangement_id)) {
    return errorResponse("management_arrangement_id must be a valid UUID", 400)
  }
  if (body.assigned_reviewer_id != null && !isUuid(body.assigned_reviewer_id)) {
    return errorResponse("assigned_reviewer_id must be a valid UUID", 400)
  }
  if (body.requested_move_in_date != null && !isIsoDate(body.requested_move_in_date)) {
    return errorResponse("requested_move_in_date must be a real YYYY-MM-DD date", 400)
  }
  const source = body.source ?? "staff"
  if (typeof source !== "string" || !APPLICATION_SOURCES.includes(source as (typeof APPLICATION_SOURCES)[number])) {
    return errorResponse("Invalid application source", 400)
  }

  const { data, error } = await supabase.rpc("create_rental_application_draft", {
    p_property_id: body.property_id,
    p_unit_id: body.unit_id ?? null,
    p_management_arrangement_id: body.management_arrangement_id ?? null,
    p_requested_move_in_date: body.requested_move_in_date ?? null,
    p_source: source,
    p_assigned_reviewer_id: body.assigned_reviewer_id ?? null,
  })

  if (error) {
    if (error.code === "42501") {
      return errorResponse("You do not have permission to create an application for this property.", 403)
    }
    if (error.code === "23503") {
      return errorResponse("The selected property, unit or reviewer could not be found.", 404)
    }
    if (error.code === "23514" || error.code === "22023") {
      return errorResponse("The selected property, unit or management arrangement is not valid.", 400)
    }
    return dbError("applications/create-draft", error, 500)
  }

  return successResponse(data, 201)
})
