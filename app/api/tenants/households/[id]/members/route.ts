import { withAuth, successResponse, HttpError, dbError } from "@/lib/api"
import { encryptRow } from "@/lib/crypto/pii-columns"
import { canManageHousehold, mapHouseholdMember } from "@/lib/tenant/households"

const MEMBER_SELECT = "id, household_id, tenant_id, full_name, email, phone, role, relationship, occupancy_status, occupancy_start, occupancy_end, approved_by, approved_at, notes, created_at, tenants(id, full_name, email, phone)"
const MEMBER_ROLES = new Set([
  "primary_leaseholder", "co_tenant", "approved_occupant", "dependant",
  "guarantor", "emergency_contact", "authorised_visitor",
])

export const POST = withAuth(async (req, { supabase, userId }, params) => {
  const permission = await canManageHousehold(supabase, params.id)
  if (permission.error || !permission.allowed) throw new HttpError("You cannot manage this household", 403)

  const { data: household, error: householdError } = await supabase
    .from("tenant_households")
    .select("id, user_id, company_id, property_id")
    .eq("id", params.id)
    .maybeSingle()
  if (householdError || !household) throw new HttpError("Household not found", 404)

  const body = await req.json().catch(() => null)
  const role = typeof body?.role === "string" ? body.role : "approved_occupant"
  if (!MEMBER_ROLES.has(role)) throw new HttpError("Invalid household member role", 400)
  const tenantId = typeof body?.tenant_id === "string" && body.tenant_id.trim() ? body.tenant_id.trim() : null
  if (tenantId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tenantId)) {
    throw new HttpError("Invalid tenant identity", 400)
  }

  if ((role === "primary_leaseholder" || role === "co_tenant") && !tenantId) {
    throw new HttpError("Leaseholders and co-tenants must be linked to a tenant identity", 400)
  }
  if (role === "primary_leaseholder") {
    const { data: existing, error: primaryError } = await supabase
      .from("household_members")
      .select("id")
      .eq("household_id", params.id)
      .eq("role", "primary_leaseholder")
      .in("occupancy_status", ["pending", "approved"])
      .limit(1)
    if (primaryError) return dbError("check primary leaseholder", primaryError, 500)
    if (existing?.length) throw new HttpError("This household already has a pending or approved primary leaseholder", 409)
  }

  let fullName: string | null = null
  let email: string | null = null
  let phone: string | null = null
  if (tenantId) {
    const { data: tenant, error: tenantError } = await supabase
      .from("tenants")
      .select("id, company_id, property_id")
      .eq("id", tenantId)
      .maybeSingle()
    if (tenantError || !tenant) throw new HttpError("Selected tenant not found", 404)
    if (tenant.company_id !== household.company_id || tenant.property_id !== household.property_id) {
      throw new HttpError("Selected tenant must belong to the household workspace and property", 400)
    }
  } else {
    fullName = typeof body?.full_name === "string" ? body.full_name.trim() : ""
    if (!fullName || fullName.length > 160) throw new HttpError("Enter the occupant's full name", 400)
    email = typeof body?.email === "string" ? body.email.trim().toLowerCase() || null : null
    phone = typeof body?.phone === "string" ? body.phone.trim() || null : null
    if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      throw new HttpError("Enter a valid email address", 400)
    }
    if (phone && phone.length > 32) throw new HttpError("Phone number is too long", 400)
  }

  const insert = encryptRow("household_members", {
    user_id: userId,
    company_id: household.company_id,
    household_id: params.id,
    tenant_id: tenantId,
    full_name: fullName,
    email,
    phone,
    role,
    relationship: typeof body?.relationship === "string" ? body.relationship.trim().slice(0, 100) || null : null,
    occupancy_status: "pending",
    occupancy_start: typeof body?.occupancy_start === "string" ? body.occupancy_start : null,
    notes: typeof body?.notes === "string" ? body.notes.trim().slice(0, 2000) || null : null,
  })

  const { data, error } = await supabase
    .from("household_members")
    .insert(encryptRow("household_members", insert))
    .select(MEMBER_SELECT)
    .single()
  if (error) return dbError("add household member", error, 400)
  return successResponse(mapHouseholdMember(data), 201)
})
