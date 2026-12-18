import { withAuth, successResponse, HttpError, dbError } from "@/lib/api"
import { decryptRow, encryptRow } from "@/lib/crypto/pii-columns"
import { canManageHousehold, canManageProperty, mapHousehold, mapHouseholdMember } from "@/lib/tenant/households"

const HOUSEHOLD_SELECT = [
  "id", "user_id", "company_id", "household_name", "property_id", "primary_tenant_id",
  "status", "notes", "created_at", "updated_at",
  "properties(id, name)",
  "household_members(id, tenant_id, full_name, email, phone, role, relationship, occupancy_status, occupancy_start, occupancy_end, approved_by, approved_at, notes, created_at, tenants(id, full_name, email, phone))",
].join(", ")

export const GET = withAuth(async (_req, { supabase, userId }, params) => {
  const { data: household, error } = await supabase
    .from("tenant_households")
    .select(HOUSEHOLD_SELECT)
    .eq("id", params.id)
    .maybeSingle()
  if (error) return dbError("tenant household", error, 500)
  if (!household) throw new HttpError("Household not found", 404)

  const permission = await canManageHousehold(supabase, params.id)
  if (permission.error || !permission.allowed) throw new HttpError("You cannot manage this household", 403)

  const safeHousehold = mapHousehold(household)
  const members = (household.household_members || []).map((member: any) => mapHouseholdMember(member))

  let tenantQuery = supabase
    .from("tenants")
    .select("id, company_id, property_id, full_name, email, phone")
    .order("created_at", { ascending: false })
  if (household.company_id) tenantQuery = tenantQuery.eq("company_id", household.company_id)
  else tenantQuery = tenantQuery.eq("user_id", userId).is("company_id", null)
  if (household.property_id) tenantQuery = tenantQuery.eq("property_id", household.property_id)
  else tenantQuery = tenantQuery.is("property_id", null)

  const { data: tenantRows, error: tenantError } = await tenantQuery
  if (tenantError) return dbError("household tenant options", tenantError, 500)
  const tenantOptions = (tenantRows || []).map((tenant: any) => decryptRow("tenants", tenant))

  let propertyQuery = supabase
    .from("properties")
    .select("id, name, company_id, user_id")
    .order("name", { ascending: true })
  if (household.company_id) propertyQuery = propertyQuery.eq("company_id", household.company_id)
  else propertyQuery = propertyQuery.eq("user_id", userId).is("company_id", null)

  const { data: propertyRows, error: propertyError } = await propertyQuery
  if (propertyError) return dbError("household property options", propertyError, 500)
  const propertyPermissions = await Promise.all((propertyRows || []).map(async (property: any) => {
    const result = await canManageProperty(supabase, property.id)
    return { property, allowed: !result.error && result.allowed }
  }))

  return successResponse({
    household: safeHousehold,
    members,
    tenantOptions,
    propertyOptions: propertyPermissions.filter((entry) => entry.allowed).map(({ property }) => ({
      id: property.id, name: property.name, company_id: property.company_id,
    })),
    canManage: true,
  })
})

export const PATCH = withAuth(async (req, { supabase }, params) => {
  const permission = await canManageHousehold(supabase, params.id)
  if (permission.error || !permission.allowed) throw new HttpError("You cannot manage this household", 403)

  const body = await req.json().catch(() => null)
  const { data: current, error: currentError } = await supabase
    .from("tenant_households")
    .select("id, company_id, property_id")
    .eq("id", params.id)
    .maybeSingle()
  if (currentError || !current) throw new HttpError("Household not found", 404)

  const update: Record<string, any> = { updated_at: new Date().toISOString() }
  if (body?.household_name !== undefined) {
    const name = typeof body.household_name === "string" ? body.household_name.trim() : ""
    if (!name || name.length > 120) throw new HttpError("Household name must be 1–120 characters", 400)
    update.household_name = name
  }
  if (body?.notes !== undefined) {
    if (body.notes !== null && typeof body.notes !== "string") throw new HttpError("Household notes must be text", 400)
    update.notes = typeof body.notes === "string" ? body.notes.trim() : null
  }
  if (body?.property_id !== undefined) {
    const propertyId = typeof body.property_id === "string" && body.property_id.trim() ? body.property_id.trim() : null
    if (propertyId) {
      const { data: property, error: propertyError } = await supabase
        .from("properties")
        .select("id, company_id")
        .eq("id", propertyId)
        .maybeSingle()
      if (propertyError || !property) throw new HttpError("Property not found", 404)
      if (property.company_id !== current.company_id) throw new HttpError("Household and property must belong to the same workspace", 400)
      const propertyPermission = await canManageProperty(supabase, propertyId)
      if (propertyPermission.error || !propertyPermission.allowed) throw new HttpError("You cannot manage this property", 403)
    }
    update.property_id = propertyId
  }
  if (Object.keys(update).length === 1) throw new HttpError("No household fields to update", 400)

  const { data, error } = await supabase
    .from("tenant_households")
    .update(encryptRow("tenant_households", update))
    .eq("id", params.id)
    .select(HOUSEHOLD_SELECT)
    .single()
  if (error) return dbError("update household", error, 400)
  return successResponse(mapHousehold(data))
})

