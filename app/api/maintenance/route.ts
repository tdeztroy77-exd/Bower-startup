import { withAuth, successResponse, errorResponse, pickFields, blankToNull, toNumberOrNull, HttpError, dbError } from "@/lib/api"
import type { NextRequest } from "next/server"
import { decryptRow, encryptRow } from "@/lib/crypto/pii-columns"
import { runAutomations } from "@/lib/automations/runner"

const MAINTENANCE_FIELDS = [
  "property_id",
  "tenant_id",
  "unit_id",
  "space_id",
  "task_type_id",
  "management_arrangement_id",
  "assigned_member_id",
  "title",
  "description",
  "category",
  "priority",
  "status",
  "contractor_name",
  "contractor_phone",
  "estimated_cost",
  "actual_cost",
  "scheduled_date",
  "completed_date",
  "notes",
] as const

export const GET = withAuth(async (req: NextRequest, { supabase }) => {
  const { searchParams } = new URL(req.url)
  const propertyId = searchParams.get("property_id")
  const status = searchParams.get("status")
  const priority = searchParams.get("priority")

  let query = supabase
    .from("maintenance_requests")
    .select("*, properties(name, address), tenants(full_name), property_units(unit_code, name)")
    .order("created_at", { ascending: false })

  if (propertyId) query = query.eq("property_id", propertyId)
  if (status) query = query.eq("status", status)
  if (priority) query = query.eq("priority", priority)

  const { data, error } = await query
  if (error) return dbError("maintenance", error, 500)
  const rows = (data || []).map((source: any) => {
    const row = decryptRow("maintenance_requests", source)
    if (row.tenants) row.tenants = decryptRow("tenants", row.tenants)
    return row
  })
  return successResponse(rows)
})

export const POST = withAuth(async (req: NextRequest, { supabase, userId }) => {
  const body = await req.json().catch(() => null)
  const fields = pickFields<Record<string, any>>(body, MAINTENANCE_FIELDS)

  if (!blankToNull(fields.property_id)) throw new HttpError("property_id is required", 400)
  if (!blankToNull(fields.title)) throw new HttpError("title is required", 400)
  if (!blankToNull(fields.description)) throw new HttpError("description is required", 400)

  const propertyId = blankToNull(fields.property_id) as string
  const { data: property, error: propertyError } = await supabase.from("properties").select("id, company_id").eq("id", propertyId).maybeSingle()
  if (propertyError || !property) throw new HttpError("Property not found in this workspace", 404)

  const insert = {
    ...fields,
    user_id: userId,
    property_id: propertyId,
    company_id: property.company_id,
    unit_id: blankToNull(fields.unit_id),
    space_id: blankToNull(fields.space_id),
    task_type_id: blankToNull(fields.task_type_id),
    management_arrangement_id: blankToNull(fields.management_arrangement_id),
    assigned_member_id: blankToNull(fields.assigned_member_id),
    tenant_id: blankToNull(fields.tenant_id),
    status: blankToNull(fields.status) || "open",
    priority: blankToNull(fields.priority) || "medium",
    category: blankToNull(fields.category) || "general",
    contractor_name: blankToNull(fields.contractor_name),
    contractor_phone: blankToNull(fields.contractor_phone),
    estimated_cost: toNumberOrNull(fields.estimated_cost),
    actual_cost: toNumberOrNull(fields.actual_cost),
    scheduled_date: blankToNull(fields.scheduled_date),
    completed_date: blankToNull(fields.completed_date),
    notes: blankToNull(fields.notes),
  }

  const { data, error } = await supabase
    .from("maintenance_requests")
    .insert([encryptRow("maintenance_requests", insert)])
    .select("*, properties(name, address), tenants(full_name), property_units(unit_code, name)")
    .single()

  if (error) return dbError("maintenance", error, 500)
  const row = decryptRow("maintenance_requests", data as Record<string, any>)
  if (row.tenants) row.tenants = decryptRow("tenants", row.tenants)

  await runAutomations(userId, "maintenance.created", {
    maintenance_id: row.id,
    title: row.title,
    priority: row.priority,
    link: `/dashboard/maintenance/${row.id}`,
  })

  return successResponse(row, 201)
})
