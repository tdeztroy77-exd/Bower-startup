import { withAuth, dbError, successResponse, errorResponse, HttpError, blankToNull, toNumberOrNull } from "@/lib/api"
import { CompanyAuthError, requireCompanyMember } from "@/lib/company/auth"

const SERVICES = [
  "leasing", "rent_collection", "tenant_relations", "maintenance", "inspections",
  "accounting", "compliance", "marketing", "renewals", "reporting",
]
const FEE_MODELS = ["percentage", "fixed", "hybrid", "per_unit", "none"]
const FREQUENCIES = ["monthly", "quarterly", "annually", "one_off"]

function contextError(error: unknown) {
  if (error instanceof CompanyAuthError) return errorResponse(error.message, error.status)
  return dbError("app/api/company/management-requests/route.ts:workspace", error, 500)
}

/** Requests and decisions visible to the currently selected company workspace. */
export const GET = withAuth(async (_request, { supabase, userId }) => {
  let context: Awaited<ReturnType<typeof requireCompanyMember>>
  try {
    context = await requireCompanyMember(supabase, userId)
  } catch (error) {
    return contextError(error)
  }

  const { data, error } = await supabase
    .from("property_management_arrangements")
    .select("id, property_id, unit_id, company_id, created_by, agreement_reference, service_scope, fee_model, fee_percentage, fixed_fee_amount, per_unit_fee_amount, currency, billing_frequency, effective_from, effective_to, status, notes, workspace_approved_at, workspace_approved_by, created_at, updated_at")
    .eq("company_id", context.company.id)
    .order("created_at", { ascending: false })

  if (error) return dbError("app/api/company/management-requests/route.ts:list", error, 500)
  return successResponse((data ?? []).map((row: any) => ({
    ...row,
    can_withdraw: ["admin", "manager"].includes(context.member.role)
      && row.status === "pending"
      && row.created_by === userId,
  })))
})

/** A company admin/manager submits a pending request; access is not granted until approval. */
export const POST = withAuth(async (request, { supabase, userId }) => {
  let context: Awaited<ReturnType<typeof requireCompanyMember>>
  try {
    context = await requireCompanyMember(supabase, userId)
  } catch (error) {
    return contextError(error)
  }

  if (!["admin", "manager"].includes(context.member.role)) {
    return errorResponse("Only company administrators and managers can request property management access", 403)
  }

  const body = await request.json().catch(() => null)
  if (!body || typeof body !== "object") return errorResponse("A valid request body is required", 400)

  const propertyId = typeof body.property_id === "string" ? body.property_id.trim() : ""
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(propertyId)) {
    return errorResponse("Enter the property ID from the property link", 400)
  }

  const serviceScope = body.service_scope === undefined ? [] : body.service_scope
  if (!Array.isArray(serviceScope) || serviceScope.some((service) => !SERVICES.includes(service))) {
    return errorResponse("Choose valid management services", 400)
  }

  const feeModel = (typeof body.fee_model === "string" ? body.fee_model : "none") as typeof FEE_MODELS[number]
  if (!FEE_MODELS.includes(feeModel)) return errorResponse("Invalid management fee model", 400)
  const frequency = (typeof body.billing_frequency === "string" ? body.billing_frequency : "monthly") as typeof FREQUENCIES[number]
  if (!FREQUENCIES.includes(frequency)) return errorResponse("Invalid billing frequency", 400)

  const effectiveFrom = typeof body.effective_from === "string" && body.effective_from
    ? body.effective_from
    : new Date().toISOString().slice(0, 10)
  const effectiveTo = blankToNull(body.effective_to) as string | null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom) || (effectiveTo && (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveTo) || effectiveTo < effectiveFrom))) {
    return errorResponse("The agreement dates are invalid", 400)
  }

  const percentage = toNumberOrNull(body.fee_percentage)
  const fixed = toNumberOrNull(body.fixed_fee_amount)
  const perUnit = toNumberOrNull(body.per_unit_fee_amount)
  let fees: Record<string, number | null> = {
    fee_percentage: null,
    fixed_fee_amount: null,
    per_unit_fee_amount: null,
  }

  if (feeModel === "percentage") {
    if (percentage === null || percentage <= 0 || percentage > 100) return errorResponse("Percentage fee must be greater than 0 and no more than 100", 400)
    fees.fee_percentage = percentage
  } else if (feeModel === "fixed") {
    if (fixed === null || fixed <= 0) return errorResponse("Fixed fee must be greater than 0", 400)
    fees.fixed_fee_amount = fixed
  } else if (feeModel === "hybrid") {
    if (percentage === null || percentage <= 0 || percentage > 100 || fixed === null || fixed <= 0) return errorResponse("Hybrid fees require a valid percentage and fixed amount", 400)
    fees.fee_percentage = percentage
    fees.fixed_fee_amount = fixed
  } else if (feeModel === "per_unit") {
    if (perUnit === null || perUnit <= 0) return errorResponse("Per-unit fee must be greater than 0", 400)
    fees.per_unit_fee_amount = perUnit
  }

  const currency = String(body.currency || "KES").toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) return errorResponse("Currency must be a three-letter ISO currency code", 400)

  const payload = {
    property_id: propertyId,
    company_id: context.company.id,
    created_by: userId,
    unit_id: blankToNull(body.unit_id),
    agreement_reference: blankToNull(body.agreement_reference),
    service_scope: [...new Set(serviceScope)],
    fee_model: feeModel,
    ...fees,
    currency,
    billing_frequency: frequency,
    effective_from: effectiveFrom,
    effective_to: effectiveTo,
    status: "pending",
    lead_member_id: blankToNull(body.lead_member_id),
    assigned_member_id: blankToNull(body.assigned_member_id),
    notes: blankToNull(body.notes),
  }

  const { data, error } = await supabase
    .from("property_management_arrangements")
    .insert(payload)
    .select("id, property_id, company_id, created_by, agreement_reference, service_scope, fee_model, fee_percentage, fixed_fee_amount, per_unit_fee_amount, currency, billing_frequency, effective_from, effective_to, status, created_at")
    .single()

  if (error?.code === "23P01") throw new HttpError("This unit/service/date scope overlaps an existing active or pending agreement", 409)
  if (error?.code === "23503") throw new HttpError("The property, selected unit, or team assignment could not be found", 400)
  if (error?.code === "42501") throw new HttpError("Your company cannot submit this management request", 403)
  if (error) return dbError("app/api/company/management-requests/route.ts:create", error, 400)
  return successResponse(data, 201)
})
