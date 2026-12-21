import { withAuth, successResponse, errorResponse, pickFields, blankToNull, toNumberOrNull, HttpError, dbError } from "@/lib/api"
import type { NextRequest } from "next/server"
import { decryptRow } from "@/lib/crypto/pii-columns"
import { runAutomations } from "@/lib/automations/runner"

const PAYMENT_FIELDS = [
  "tenant_id",
  "property_id",
  "unit_id",
  "management_arrangement_id",
  "amount",
  "due_date",
  "paid_date",
  "payment_date",
  "payment_method",
  "status",
  "late_fee",
  "reference_number",
  "notes",
] as const

function decryptPaymentTenant<T>(row: T): T {
  if (!row || typeof row !== "object") return row
  const value = row as Record<string, any>
  const relation = value["tenants"]
  if (Array.isArray(relation)) value["tenants"] = relation.map((tenant) => tenant ? decryptRow("tenants", tenant) : tenant)
  else if (relation && typeof relation === "object") value["tenants"] = decryptRow("tenants", relation)
  return row
}

export const GET = withAuth(async (req: NextRequest, { supabase }) => {
  const { searchParams } = new URL(req.url)
  const tenantId = searchParams.get("tenant_id")
  const propertyId = searchParams.get("property_id")
  const status = searchParams.get("status")
  const month = searchParams.get("month")
  const year = searchParams.get("year")
  const limitParam = searchParams.get("limit")
  const orderBy = searchParams.get("order_by") === "due_date" ? "due_date" : "payment_date"

  let query = supabase
    .from("rent_payments")
    .select("*, tenants(full_name, email), properties(name, address), property_units(unit_code, name)")
    .order(orderBy, { ascending: false })

  if (tenantId) query = query.eq("tenant_id", tenantId)
  if (propertyId) query = query.eq("property_id", propertyId)
  if (status) query = query.eq("status", status)

  if (month && /^\\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    const [y, m] = month.split("-").map(Number)
    if (y && m) {
      const start = new Date(Date.UTC(y, m - 1, 1)).toISOString()
      const end = new Date(Date.UTC(y, m, 0, 23, 59, 59)).toISOString()
      if (searchParams.get("include_paid_month") === "true") {
        if (searchParams.get("include_paid_month") === "true") {
        query = query.or(`and(due_date.gte.${start},due_date.lte.${end}),and(paid_date.gte.${start},paid_date.lte.${end})`)
      } else {
        query = query.gte("due_date", start).lte("due_date", end)
      }
      } else {
        query = query.gte("due_date", start).lte("due_date", end)
      }
    }
  } else if (year) {
    const start = new Date(Date.UTC(Number(year), 0, 1)).toISOString()
    const end = new Date(Date.UTC(Number(year), 11, 31, 23, 59, 59)).toISOString()
    query = query.gte("due_date", start).lte("due_date", end)
  }

  if (limitParam) {
    const requestedLimit = Number(limitParam)
    if (Number.isFinite(requestedLimit) && requestedLimit > 0) query = query.limit(Math.min(100, Math.floor(requestedLimit)))
  }

  const { data, error } = await query
  if (error) return dbError("payments", error, 500)
  return successResponse((data ?? []).map((row: Record<string, any>) => decryptPaymentTenant(row)))
})

export const POST = withAuth(async (req: NextRequest, { supabase, userId }) => {
  const body = await req.json().catch(() => null)
  const fields = pickFields<Record<string, any>>(body, PAYMENT_FIELDS)

  const amount = toNumberOrNull(fields.amount)
  if (amount === null || amount <= 0) throw new HttpError("amount must be greater than zero", 400)
  if (!blankToNull(fields.tenant_id)) throw new HttpError("tenant_id is required", 400)
  if (!blankToNull(fields.property_id)) throw new HttpError("property_id is required", 400)

  // Every referenced row must belong to the caller. Without this check a
  // landlord could file a payment against another landlord's property or
  // tenant by id.
  const propertyId = blankToNull(fields.property_id) as string
  const tenantId = blankToNull(fields.tenant_id) as string

  const { data: property } = await supabase
    .from("properties")
    .select("id")
    .eq("id", propertyId)
    .maybeSingle()
  if (!property) throw new HttpError("Property not found", 404)

  const { data: tenant } = await supabase
    .from("tenants")
    .select("id, property_id, unit_id")
    .eq("id", tenantId)
    .maybeSingle()
  if (!tenant) throw new HttpError("Tenant not found", 404)
  if (tenant.property_id && tenant.property_id !== propertyId) {
    throw new HttpError("The selected property does not match this tenant", 400)
  }

  // Only settled payments receive a payment date. A pending invoice is not cash received.
  const insert = {
    ...fields,
    user_id: userId,
    amount,
    late_fee: toNumberOrNull(fields.late_fee) ?? 0,
    payment_date: blankToNull(fields.payment_date) || blankToNull(fields.paid_date) || (["paid", "completed"].includes(String(fields.status || "pending")) ? new Date().toISOString().slice(0, 10) : null),
    paid_date: blankToNull(fields.paid_date) || (["paid", "completed"].includes(String(fields.status || "pending")) ? blankToNull(fields.payment_date) || new Date().toISOString().slice(0, 10) : null),
    due_date: blankToNull(fields.due_date),
    status: blankToNull(fields.status) || "pending",
    payment_method: blankToNull(fields.payment_method) || "cash",
    notes: blankToNull(fields.notes),
  }

  const { data, error } = await supabase
    .from("rent_payments")
    .insert([insert])
    .select("*, tenants(full_name, email), properties(name, address), property_units(unit_code, name)")
    .single()

  if (error) return dbError("payments", error, 500)

  if (["paid", "completed"].includes(String(insert.status))) {
    await runAutomations(userId, "payment.received", {
      payment_id: data.id,
      tenant_id: data.tenant_id,
      amount: Number(data.amount || 0),
      title: `Payment of KES ${Number(data.amount || 0).toLocaleString("en-KE")} recorded`,
      link: "/dashboard/finances",
    })
  }

  return successResponse(decryptPaymentTenant(data), 201)
})
