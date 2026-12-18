import { withAuth, successResponse, HttpError, dbError } from "@/lib/api"
import { encryptRow } from "@/lib/crypto/pii-columns"
import { canManageHousehold, mapHouseholdMember } from "@/lib/tenant/households"

const MEMBER_SELECT = "id, household_id, tenant_id, full_name, email, phone, role, relationship, occupancy_status, occupancy_start, occupancy_end, approved_by, approved_at, notes, created_at, tenants(id, full_name, email, phone)"
const ALLOWED_STATUSES = new Set(["approved", "declined", "moved_out"])

export const PATCH = withAuth(async (req, { supabase, userId }, params) => {
  const permission = await canManageHousehold(supabase, params.id)
  if (permission.error || !permission.allowed) throw new HttpError("You cannot manage this household", 403)

  const { data: member, error: memberError } = await supabase
    .from("household_members")
    .select("id, household_id, role")
    .eq("id", params.memberId)
    .eq("household_id", params.id)
    .maybeSingle()
  if (memberError || !member) throw new HttpError("Household member not found", 404)

  const body = await req.json().catch(() => null)
  const status = typeof body?.occupancy_status === "string" ? body.occupancy_status : ""
  if (!ALLOWED_STATUSES.has(status)) throw new HttpError("Invalid household member status", 400)

  if (member.role === "primary_leaseholder" && (status === "approved" || status === "moved_out")) {
    const { error } = await supabase.rpc("set_household_primary_leaseholder", {
      p_member_id: params.memberId,
      p_status: status,
    })
    if (error) return dbError("update primary leaseholder", error, 400)
  } else {
    const now = new Date().toISOString()
    const update: Record<string, any> = {
      occupancy_status: status,
      updated_at: now,
    }
    if (status === "approved") {
      update.approved_by = userId
      update.approved_at = now
      update.occupancy_start = body?.occupancy_start || now.slice(0, 10)
    }
    if (status === "declined") {
      update.approved_by = null
      update.approved_at = null
      update.occupancy_end = null
    }
    if (status === "moved_out") update.occupancy_end = now.slice(0, 10)

    const { error } = await supabase
      .from("household_members")
      .update(encryptRow("household_members", update))
      .eq("id", params.memberId)
      .eq("household_id", params.id)
    if (error) return dbError("update household member", error, 400)
  }

  const { data, error } = await supabase
    .from("household_members")
    .select(MEMBER_SELECT)
    .eq("id", params.memberId)
    .eq("household_id", params.id)
    .single()
  if (error) return dbError("load updated household member", error, 500)
  return successResponse(mapHouseholdMember(data))
})
