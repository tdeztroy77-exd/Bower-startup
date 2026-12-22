import { withAuth, successResponse, errorResponse, pickFields, blankToNull, toNumberOrNull, HttpError, dbError } from "@/lib/api"
import type { NextRequest } from "next/server"
import { decryptRow, encryptRow } from "@/lib/crypto/pii-columns"
import { createServiceClient } from "@/lib/supabase/service"
import { runAutomations } from "@/lib/automations/runner"

const TENANT_FIELDS = [
  "full_name",
  "first_name",
  "last_name",
  "email",
  "phone",
  "property_id",
  "unit_id",
  "lease_start_date",
  "lease_end_date",
  "monthly_rent",
  "deposit_amount",
  "deposit_paid",
  "status",
  "notes",
  "emergency_contact_name",
  "emergency_contact_phone",
  "emergency_contact_email",
] as const

const TENANT_SELECT = "id, user_id, company_id, property_id, unit_id, tenant_type, assigned_member_id, management_arrangement_id, full_name, first_name, last_name, email, phone, lease_start_date, lease_end_date, monthly_rent, deposit_amount, status, notes, emergency_contact_name, emergency_contact_phone, emergency_contact_email, archived_at, created_at, updated_at, properties(name, address), property_units(unit_code, name)"

export const GET = withAuth(async (req: NextRequest, { supabase }) => {
  const { searchParams } = new URL(req.url)
  const propertyId = searchParams.get("property_id")
  const status = searchParams.get("status")

  let query = supabase
    .from("tenants")
    .select(TENANT_SELECT)
    .order("created_at", { ascending: false })

  if (propertyId) query = query.eq("property_id", propertyId)
  if (status) query = query.eq("status", status)

  const { data, error } = await query
  if (error) return dbError("tenants", error, 500)
  const rows = (data ?? []).map((row: Record<string, unknown>) => decryptRow("tenants", row)) as Array<Record<string, any>>

  // Latest signature status per tenant, so the tenant list can show who still
  // needs to sign without opening each tenant page.
  const signatureByTenant = new Map<string, "unsigned" | "viewed" | "signed">()
  const ids = rows.map((row) => String(row.id || "")).filter(Boolean)
  if (ids.length) {
    const service = createServiceClient()
    if (service) {
      const { data: requests } = await service
        .from("esign_requests")
        .select("tenant_id, status, created_at")
        .in("tenant_id", ids)
        .order("created_at", { ascending: false })
      for (const request of requests || []) {
        if (!request.tenant_id || signatureByTenant.has(request.tenant_id)) continue
        // A withdrawn request does not count; keep looking at older ones.
        if (request.status === "void") continue
        signatureByTenant.set(
          request.tenant_id,
          request.status === "signed" ? "signed" : request.status === "viewed" ? "viewed" : "unsigned",
        )
      }
    }
  }

  return successResponse(rows.map((row) => ({ ...row, signature_status: signatureByTenant.get(String(row.id || "")) || "unsigned" })))
})

export const POST = withAuth(async (req: NextRequest, { supabase, userId }) => {
  const body = await req.json().catch(() => null)
  const fields = pickFields<Record<string, any>>(body, TENANT_FIELDS)

  // Normalise the name — accept either full_name OR first_name+last_name.
  const firstName = blankToNull(fields.first_name) as string | null
  const lastName = blankToNull(fields.last_name) as string | null
  const fullName =
    (blankToNull(fields.full_name) as string | null) ||
    [firstName, lastName].filter(Boolean).join(" ") ||
    null

  if (!fullName) throw new HttpError("full_name is required (or first_name + last_name)", 400)
  if (!fields.phone) throw new HttpError("phone is required", 400)

  const propertyId = blankToNull(fields.property_id) as string | null
  let propertyCompanyId: string | null = null
  if (propertyId) {
    const { data: property, error: propertyError } = await supabase.from("properties").select("id, company_id").eq("id", propertyId).maybeSingle()
    if (propertyError || !property) throw new HttpError("The selected property is not available in this workspace", 404)
    propertyCompanyId = property.company_id
  }

  const insert: Record<string, any> = {
    user_id: userId,
    full_name: fullName,
    first_name: firstName,
    last_name: lastName,
    email: blankToNull(fields.email),
    phone: fields.phone,
    property_id: propertyId,
    unit_id: blankToNull(fields.unit_id),
    company_id: propertyCompanyId,
    lease_start_date: blankToNull(fields.lease_start_date),
    lease_end_date: blankToNull(fields.lease_end_date),
    monthly_rent: toNumberOrNull(fields.monthly_rent),
    deposit_amount: toNumberOrNull(fields.deposit_amount) ?? toNumberOrNull(fields.deposit_paid),
    status: blankToNull(fields.status) || "active",
    notes: blankToNull(fields.notes),
    emergency_contact_name: blankToNull(fields.emergency_contact_name),
    emergency_contact_phone: blankToNull(fields.emergency_contact_phone),
    emergency_contact_email: blankToNull(fields.emergency_contact_email),
  }

  const { data, error } = await supabase
    .from("tenants")
.insert([encryptRow("tenants", insert)])
    .select(TENANT_SELECT)
    .single()

  if (error) return dbError("tenants", error, 500)

  await runAutomations(userId, "tenant.created", {
    tenant_id: data.id,
    tenant_name: fullName,
    property_id: propertyId,
    link: `/dashboard/tenants/${data.id}`,
  })

  return successResponse(decryptRow("tenants", data), 201)
})
