import { withAuth, successResponse, errorResponse, HttpError, dbError } from "@/lib/api"
import { stkQuery, amountSatisfiesInvoice } from "@/lib/mpesa/daraja"
import { encryptRow } from "@/lib/crypto/pii-columns"

/**
 * GET /api/mpesa/status?checkout=<CheckoutRequestID>
 *
 * Polls Daraja and settles the linked rent invoice. The callback is the
 * primary settlement path, but polling must be able to finish the same
 * workflow when a callback is delayed or missed.
 */
export const GET = withAuth(async (req, { supabase, userId }) => {
  const url = new URL(req.url)
  const checkout = url.searchParams.get("checkout")
  if (!checkout) throw new HttpError("Provide ?checkout=", 400)

  const { data: row, error: rowErr } = await supabase
    .from("mpesa_transactions")
    .select("id, status, result_desc, checkout_request_id, payment_id, tenant_id, amount")
    .eq("checkout_request_id", checkout)
    .eq("user_id", userId)
    .maybeSingle()
  if (rowErr) return dbError("mpesa/status", rowErr, 500)
  if (!row) return errorResponse("M-Pesa transaction not found", 404)

  // A completed transaction has already passed the settlement path.
  if (row.status === "completed" || row.status === "failed" || row.status === "cancelled") {
    return successResponse(row)
  }

  const result = await stkQuery(checkout).catch((e) => ({ error: e.message }))
  if ((result as any).error) {
    console.error("[api] mpesa/status daraja query failed", (result as any).error)
    return errorResponse("Could not reach the M-Pesa gateway", 502)
  }

  const resultCode = (result as any).ResultCode
  const newStatus = resultCode === null || resultCode === undefined
    ? "pending"
    : String(resultCode) === "0" ? "completed" : "failed"

  const { data: updated, error: updateErr } = await supabase
    .from("mpesa_transactions")
    .update(encryptRow("mpesa_transactions", {
      status: newStatus,
      result_code: resultCode == null ? null : String(resultCode),
      result_desc: (result as any).ResultDesc ?? null,
      raw_response: {
        ResultCode: (result as any).ResultCode ?? null,
        ResultDesc: (result as any).ResultDesc ?? null,
      },
      completed_at: newStatus === "completed" ? new Date().toISOString() : null,
    }))
    .eq("id", row.id)
    .eq("user_id", userId)
    .select("id, status, result_desc, checkout_request_id, payment_id, tenant_id, amount")
    .single()
  if (updateErr) return dbError("mpesa/status", updateErr, 500)

  if (newStatus !== "completed") return successResponse(updated)

  // The amount was validated against the invoice before the STK request.
  // Re-check the invoice before marking it paid; never settle a changed invoice.
  if (row.payment_id) {
    const { data: invoice, error: invoiceErr } = await supabase
      .from("rent_payments")
      .select("id, amount, late_fee, status")
      .eq("id", row.payment_id)
      .eq("user_id", userId)
      .maybeSingle()
    if (invoiceErr) return dbError("mpesa/status invoice lookup", invoiceErr, 500)
    if (!invoice) return successResponse({ ...updated, settlement_warning: "The linked rent invoice could not be found." })

    const invoiceTotal = Number(invoice.amount || 0) + Number(invoice.late_fee || 0)
    if (!amountSatisfiesInvoice(invoiceTotal, Number(row.amount))) {
      const message = "M-Pesa confirmed, but the settled amount no longer matches the invoice. Review required."
      await supabase.from("mpesa_transactions").update(encryptRow("mpesa_transactions", { result_desc: message })).eq("id", row.id)
      return successResponse({ ...updated, settlement_warning: message })
    }

    const { error: settleErr } = await supabase
      .from("rent_payments")
      .update({
        status: "paid",
        paid_date: new Date().toISOString().slice(0, 10),
        payment_date: new Date().toISOString().slice(0, 10),
        payment_method: "mpesa",
      })
      .eq("id", invoice.id)
      .eq("user_id", userId)
    if (settleErr) return dbError("mpesa/status invoice settlement", settleErr, 500)
  } else {
    // A tenant can pay their monthly rent without an invoice ID. Persist that
    // successful charge into the rent ledger instead of leaving it as an
    // orphaned M-Pesa transaction.
    const { data: tenant, error: tenantErr } = await supabase
      .from("tenants")
      .select("id, property_id")
      .eq("id", row.tenant_id)
      .eq("user_id", userId)
      .maybeSingle()
    if (tenantErr) return dbError("mpesa/status tenant lookup", tenantErr, 500)
    if (!tenant?.property_id) {
      return successResponse({ ...updated, settlement_warning: "M-Pesa succeeded, but this tenant has no linked property. Record the payment after linking a property." })
    }

    const reference = row.checkout_request_id
    const { data: existing, error: existingErr } = await supabase
      .from("rent_payments")
      .select("id")
      .eq("user_id", userId)
      .eq("reference_number", reference)
      .maybeSingle()
    if (existingErr) return dbError("mpesa/status duplicate check", existingErr, 500)

    if (!existing) {
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Nairobi",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date())
      const { data: payment, error: insertErr } = await supabase
        .from("rent_payments")
        .insert({
          user_id: userId,
          tenant_id: tenant.id,
          property_id: tenant.property_id,
          amount: Number(row.amount),
          due_date: today,
          paid_date: today,
          payment_date: today,
          payment_method: "mpesa",
          status: "paid",
          reference_number: reference,
          notes: "Settled via M-Pesa STK Push",
        })
        .select("id")
        .single()
      if (insertErr) return dbError("mpesa/status payment record", insertErr, 500)

      const { error: linkErr } = await supabase
        .from("mpesa_transactions")
        .update(encryptRow("mpesa_transactions", { payment_id: payment.id }))
        .eq("id", row.id)
        .eq("user_id", userId)
      if (linkErr) return dbError("mpesa/status link payment", linkErr, 500)
    } else {
      await supabase
        .from("mpesa_transactions")
        .update(encryptRow("mpesa_transactions", { payment_id: existing.id }))
        .eq("id", row.id)
        .eq("user_id", userId)
    }
  }

  return successResponse({ ...updated, status: "completed", settled: true })
})
