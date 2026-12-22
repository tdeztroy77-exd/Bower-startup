import { withAuth, successResponse, errorResponse, pickFields, blankToNull, toNumberOrNull, HttpError, dbError } from "@/lib/api"
import { decryptRow, encryptRow } from "@/lib/crypto/pii-columns"

const TENANT_FIELDS = [
  "full_name", "first_name", "last_name", "email", "phone",
  "property_id", "unit_id", "lease_start_date", "lease_end_date", "monthly_rent",
  "deposit_amount", "deposit_paid", "status", "notes", "archived_at",
  "emergency_contact_name", "emergency_contact_phone", "emergency_contact_email",
] as const

const TENANT_SELECT = "id, user_id, company_id, property_id, unit_id, tenant_type, assigned_member_id, management_arrangement_id, full_name, first_name, last_name, email, phone, lease_start_date, lease_end_date, monthly_rent, deposit_amount, status, notes, emergency_contact_name, emergency_contact_phone, emergency_contact_email, archived_at, created_at, updated_at, properties(name, address), property_units(unit_code, name)"

export const GET = withAuth(async (_req, { supabase }, params) => {
  const { data, error } = await supabase
    .from("tenants")
    .select(TENANT_SELECT)
    .eq("id", params.id)
    .single()

  if (error) return errorResponse("Tenant not found", 404)
  return successResponse(decryptRow("tenants", data))
})

export const PUT = withAuth(async (req, { supabase }, params) => {
  const body = await req.json().catch(() => null)
  const fields = pickFields<Record<string, any>>(body, TENANT_FIELDS)
  if (Object.keys(fields).length === 0) throw new HttpError("No fields to update", 400)

  const update: Record<string, any> = { updated_at: new Date().toISOString() }

  if (fields.first_name !== undefined) update.first_name = blankToNull(fields.first_name)
  if (fields.last_name !== undefined) update.last_name = blankToNull(fields.last_name)
  if (fields.full_name !== undefined || fields.first_name !== undefined || fields.last_name !== undefined) {
    const { data: currentName, error: currentNameError } = await supabase
      .from("tenants").select("first_name,last_name,full_name").eq("id", params.id).maybeSingle()
    if (currentNameError || !currentName) throw new HttpError("Tenant not found", 404)
    const current = decryptRow("tenants", currentName)
    const provided = blankToNull(fields.full_name) as string | null
    const first = fields.first_name !== undefined ? blankToNull(fields.first_name) : current.first_name
    const last = fields.last_name !== undefined ? blankToNull(fields.last_name) : current.last_name
    const merged = provided || [first, last].filter(Boolean).join(" ") || current.full_name
    if (!merged) throw new HttpError("Tenant name cannot be empty", 400)
    update.full_name = merged
  }
  if (fields.email !== undefined) update.email = blankToNull(fields.email)
  if (fields.phone !== undefined) update.phone = String(fields.phone || "").trim()
  if (fields.property_id !== undefined) {
    const propertyId = blankToNull(fields.property_id) as string | null
    update.property_id = propertyId
    if (!propertyId) {
      update.company_id = null
      update.unit_id = null
      update.assigned_member_id = null
      update.management_arrangement_id = null
    } else {
      const { data: property, error: propertyError } = await supabase
        .from("properties").select("id, company_id").eq("id", propertyId).maybeSingle()
      if (propertyError || !property) throw new HttpError("The selected property is not available in this workspace", 404)
      update.company_id = property.company_id
      update.unit_id = fields.unit_id === undefined ? null : blankToNull(fields.unit_id)
      update.assigned_member_id = null
      update.management_arrangement_id = null
    }
  } else if (fields.unit_id !== undefined) {
    update.unit_id = blankToNull(fields.unit_id)
    update.assigned_member_id = null
    update.management_arrangement_id = null
  }
  if (fields.lease_start_date !== undefined) update.lease_start_date = blankToNull(fields.lease_start_date)
  if (fields.lease_end_date !== undefined) update.lease_end_date = blankToNull(fields.lease_end_date)
  if (fields.monthly_rent !== undefined) update.monthly_rent = toNumberOrNull(fields.monthly_rent)
  if (fields.deposit_amount !== undefined || fields.deposit_paid !== undefined) {
    update.deposit_amount = toNumberOrNull(fields.deposit_amount) ?? toNumberOrNull(fields.deposit_paid)
  }
  if (fields.status !== undefined) update.status = fields.status
  if (fields.notes !== undefined) update.notes = blankToNull(fields.notes)
  if (fields.emergency_contact_name !== undefined) update.emergency_contact_name = blankToNull(fields.emergency_contact_name)
  if (fields.emergency_contact_phone !== undefined) update.emergency_contact_phone = blankToNull(fields.emergency_contact_phone)
  if (fields.emergency_contact_email !== undefined) update.emergency_contact_email = blankToNull(fields.emergency_contact_email)
  if (fields.archived_at !== undefined) update.archived_at = blankToNull(fields.archived_at)

  const { data, error } = await supabase
    .from("tenants")
    .update(encryptRow("tenants", update))
    .eq("id", params.id)
    .select(TENANT_SELECT)
    .single()

  if (error) return dbError("tenants/[id]", error, 400)
  if (!data) return errorResponse("Tenant not found", 404)
  return successResponse(decryptRow("tenants", data))
})

// Tenant records are historical financial and legal references. DELETE now
// archives the identity instead of cascading into payments, documents or notes.
export const DELETE = withAuth(async (_req, { supabase }, params) => {
  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from("tenants")
    .update({ archived_at: now, updated_at: now })
    .eq("id", params.id)
    .eq("status", "inactive")
    .select("id, archived_at")
    .maybeSingle()

  void encryptRow("tenants", {})
  if (error) return dbError("tenants/[id]", error, 400)
  if (!data) return errorResponse("Only former tenants can be archived. Mark the tenancy inactive first.", 409)
  return successResponse({ success: true, archived: true, tenant_id: data.id, archived_at: data.archived_at })
})
