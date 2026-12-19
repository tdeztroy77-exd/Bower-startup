import { withAuth, successResponse, HttpError, dbError } from "@/lib/api"
import { decryptRow, encryptRow } from "@/lib/crypto/pii-columns"
import { canManageProperty } from "@/lib/tenant/households"

export const GET = withAuth(async (_req, { supabase }) => {
  const { data, error } = await supabase
    .from("tenant_households")
    .select("id, user_id, company_id, household_name, property_id, primary_tenant_id, status, created_at, updated_at, properties(name), household_members(id, occupancy_status)")
    .order("created_at", { ascending: false })
  if (error) return dbError("tenant households", error, 500)

  const households = (data || []).map((source: any) => {
    const row = decryptRow("tenant_households", source)
    return {
      ...row,
      properties: source.properties ?? null,
      household_members: source.household_members ?? [],
      member_count: source.household_members?.length ?? 0,
    }
  })

  const { data: properties, error: propertyError } = await supabase
    .from("properties")
    .select("id, name, company_id")
    .order("name", { ascending: true })
  if (propertyError) return dbError("household property options", propertyError, 500)

  const permissions = await Promise.all((properties || []).map(async (property: any) => {
    const result = await canManageProperty(supabase, property.id)
    return { property, allowed: !result.error && result.allowed }
  }))
  return successResponse({
    households,
    properties: permissions.filter((entry) => entry.allowed).map(({ property }) => property),
  })
})

export const POST = withAuth(async (req, { supabase, userId }) => {
  const body = await req.json().catch(() => null)
  const householdName = typeof body?.household_name === "string" ? body.household_name.trim() : ""
  if (!householdName || householdName.length > 120) {
    throw new HttpError("Enter a household name of 1–120 characters", 400)
  }

  const propertyId = typeof body?.property_id === "string" && body.property_id.trim()
    ? body.property_id.trim()
    : null
  let companyId: string | null = null

  if (propertyId) {
    const { data: property, error: propertyError } = await supabase
      .from("properties")
      .select("id, company_id")
      .eq("id", propertyId)
      .maybeSingle()
    if (propertyError || !property) throw new HttpError("Property not found", 404)
    const permission = await canManageProperty(supabase, propertyId)
    if (permission.error || !permission.allowed) throw new HttpError("You cannot manage households for this property", 403)
    companyId = property.company_id ?? null
  }

  const insert = encryptRow("tenant_households", {
    user_id: userId,
    company_id: companyId,
    property_id: propertyId,
    household_name: householdName,
    notes: typeof body?.notes === "string" ? body.notes.trim() : null,
    status: "active",
  })
  const { data, error } = await supabase
    .from("tenant_households")
    .insert(encryptRow("tenant_households", insert))
    .select("id, user_id, company_id, household_name, property_id, primary_tenant_id, status, notes, created_at, updated_at")
    .single()
  if (error) return dbError("create household", error, 400)
  return successResponse(decryptRow("tenant_households", data), 201)
})
