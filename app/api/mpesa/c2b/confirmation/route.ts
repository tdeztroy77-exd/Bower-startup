import { NextResponse, type NextRequest } from "next/server"
import { authenticateMpesaCallback, type C2BConfirmationRequest } from "@/lib/mpesa/daraja"
import { neonConfigured, getDb } from "@/lib/db/neon"
import { reconcile, defaultRules, type C2BTransaction, type RuleDef, type TenantCandidate, type MatchContext } from "@/lib/reconcile"
import { createServiceClient } from "@/lib/supabase/service"

/**
 * POST /api/mpesa/c2b/confirmation
 *
 * Daraja calls this AFTER the customer has paid. The body has the full
 * receipt. We:
 *   1. Validate origin (Safaricom IP allowlist)
 *   2. Persist the raw transaction to c2b_transactions
 *   3. Run the reconciliation engine to match it to a tenant
 *   4. If matched, create a corresponding rent_payments row
 *   5. Write a reconciliation_audit entry for the decision
 *
 * Public endpoint, no auth (Daraja can't authenticate).
 *
 * SECURITY (INFRA-004 / AUTHZ-011): the callback is authenticated by the
 * Safaricom IP allowlist, which MUST be configured — an unset allowlist
 * rejects the callback instead of accepting every caller. The allowlist is
 * evaluated against the platform-set client address (x-vercel-forwarded-for
 * / cf-connecting-ip / x-real-ip), never the client-controllable
 * x-forwarded-for header. When MPESA_CALLBACK_SECRET is configured the
 * shared secret is required as a second factor.
 */
export const runtime = "nodejs"

export async function POST(request: NextRequest) {
  const auth = authenticateMpesaCallback(request.headers, {
    requireSecret: false,
    allowMissingSecret: true,
    requireIpAllowlist: true,
  })
  if (!auth.ok) {
    console.warn("[api/mpesa/c2b/confirmation] rejected", {
      reason: auth.reason,
      ip: auth.ip,
      ipSource: auth.ipSource,
    })
    return NextResponse.json({ ResultCode: 1, ResultDesc: "Forbidden" }, { status: 403 })
  }

  let body: C2BConfirmationRequest
  try {
    body = (await request.json()) as C2BConfirmationRequest
  } catch {
    return NextResponse.json({ ResultCode: 1, ResultDesc: "Invalid JSON" }, { status: 400 })
  }

  // Daraja expects a 200 with this exact shape.
  const ack = { ResultCode: 0, ResultDesc: "Received" }
  if (!body.TransID) return NextResponse.json(ack, { status: 200 })

  try {
    await processConfirmation(body)
  } catch (err) {
    // Always ack to Daraja — retries would create duplicates. Log for humans.
    console.error("[api/mpesa/c2b/confirmation] processing failed", err)
  }

  return NextResponse.json(ack, { status: 200 })
}

async function processConfirmation(body: C2BConfirmationRequest) {
  const amount = Number(body.TransAmount)
  const billRef = (body.BillRefNumber || "").trim()

  // Build a minimal in-memory txn for the reconciliation engine.
  const txn: C2BTransaction = {
    trans_id: body.TransID,
    trans_time: body.TransTime,
    trans_amount: amount,
    business_short_code: body.BusinessShortCode,
    bill_ref_number: billRef,
    msisdn: body.MSISDN,
    first_name: body.FirstName,
    last_name: body.LastName,
  }

  // Look up the workspace owner via Supabase (the supabase server client
  // resolves the user from cookies if the request came from the dashboard;
  // for Daraja callbacks the user context is the public paybill number —
  // we resolve the owner by matching business_short_code against the
  // `paybills.number` column).
  const owner = await resolveOwnerByShortCode(body.BusinessShortCode)
  if (!owner) {
    console.warn("[c2b] payment destination not found", { shortCode: body.BusinessShortCode })
    return
  }
  txn.paybill_id = owner.paybill_id

  // Fetch candidate tenants + rules.
  const ctx = await buildContext(owner.user_id, owner.paybill_id)
  const result = reconcile(txn, ctx)

  // Persist.
  if (neonConfigured()) {
    await persistNeon({ body, txn, owner, result })
  } else {
    await persistSupabase({ body, txn, owner, result })
  }

  console.info("[c2b] processed", {
    transId: body.TransID,
    amount,
    matched: result.matched_tenant_id,
    method: result.match_method,
    confidence: result.match_confidence,
  })
}

async function resolveOwnerByShortCode(shortCode: string): Promise<{ user_id: string; paybill_id: string } | null> {
  if (neonConfigured()) {
    try {
      const sql = getDb()
      const rows = await sql`select id, user_id from public.paybills where number = ${shortCode} and active = true limit 1`
      if (rows.length > 0) return { user_id: rows[0].user_id as string, paybill_id: rows[0].id as string }
    } catch (err) {
      console.warn("[c2b] neon lookup failed, falling back", err)
    }
  }
  try {
    const supa = createServiceClient()
    if (!supa) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required for public C2B callbacks")
    const { data, error } = await supa
      .from("paybills")
      .select("id, user_id")
      .eq("number", shortCode)
      .eq("active", true)
      .limit(1)
      .maybeSingle()
    if (error) throw error
    if (data) return { user_id: data.user_id, paybill_id: data.id }
  } catch (err) {
    console.error("[c2b] Supabase paybill lookup failed", err)
  }
  return null
}

async function buildContext(userId: string, paybillId: string): Promise<MatchContext> {
  const tenants: TenantCandidate[] = []
  const rules: RuleDef[] = [...defaultRules]

  if (neonConfigured()) {
    try {
      const sql = getDb()
      const rows = await sql`
        select t.id, t.full_name, t.phone, t.rent_amount as expected_rent,
               t.property_id, p.rent_amount as property_rent, t.lease_end
        from public.tenants t
        left join public.properties p on p.id = t.property_id
        where t.user_id = ${userId}
          and t.status = 'active'
          and t.property_id is not null
        and (t.lease_end is null or t.lease_end >= current_date)
      `
      for (const r of rows) {
        tenants.push({
          id: r.id as string,
          full_name: r.full_name as string,
          phone: (r.phone as string) || "",
          expected_rent: r.expected_rent != null ? Number(r.expected_rent) : undefined,
          property_id: r.property_id as string,
          property_rent: r.property_rent != null ? Number(r.property_rent) : undefined,
          is_active: true,
        })
      }
    } catch (err) {
      console.warn("[c2b] failed to load tenants from neon", err)
    }
  } else {
    const supa = createServiceClient()
    if (!supa) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required to reconcile C2B payments")
    const { data, error } = await supa
      .from("tenants")
      .select("id, full_name, phone, monthly_rent, property_id, properties(rent_amount)")
      .eq("user_id", userId)
      .eq("status", "active")
      .not("property_id", "is", null)
    if (error) throw error
    for (const row of data || []) {
      const property = Array.isArray(row.properties) ? row.properties[0] : row.properties
      tenants.push({
        id: row.id,
        full_name: row.full_name || "",
        phone: row.phone || "",
        expected_rent: row.monthly_rent != null ? Number(row.monthly_rent) : undefined,
        property_id: row.property_id as string,
        property_rent: property?.rent_amount != null ? Number(property.rent_amount) : undefined,
        is_active: true,
      })
    }
  }
  return { tenants, rules }
}

async function persistNeon(args: {
  body: C2BConfirmationRequest
  txn: C2BTransaction
  owner: { user_id: string; paybill_id: string }
  result: ReturnType<typeof reconcile>
}) {
  const { body, owner, result } = args
  const sql = getDb()
  const priorRows = await sql`select id from public.c2b_transactions where trans_id = ${body.TransID} limit 1`
  const isNewTransaction = priorRows.length === 0

  const rows = await sql`
    insert into public.c2b_transactions (
      user_id, paybill_id, transaction_type, trans_id, trans_time, trans_amount,
      business_short_code, bill_ref_number, invoice_number, msisdn, first_name, middle_name, last_name,
      matched_tenant_id, match_method, match_confidence, match_status, raw
    ) values (
      ${owner.user_id}, ${owner.paybill_id}, ${body.TransactionType || null},
      ${body.TransID}, ${body.TransTime}, ${Number(body.TransAmount)},
      ${body.BusinessShortCode}, ${body.BillRefNumber || null}, ${body.InvoiceNumber || null},
      ${body.MSISDN}, ${body.FirstName || null}, ${body.MiddleName || null}, ${body.LastName || null},
      ${result.matched_tenant_id}, ${result.match_method}, ${result.match_confidence},
      ${result.matched_tenant_id ? "matched" : "unmatched"}, ${JSON.stringify(body)}
    )
    on conflict (trans_id) do update set
      match_status = excluded.match_status,
      matched_tenant_id = excluded.matched_tenant_id,
      match_method = excluded.match_method,
      match_confidence = excluded.match_confidence
    returning id
  `
  const c2bId = rows[0]?.id
  if (!c2bId) throw new Error("C2B transaction was not persisted")

  let matchedPaymentId: string | null = null
  let decision = result.matched_tenant_id ? "matched" : "unmatched"
  if (result.matched_tenant_id) {
    const tenantRows = await sql`
      select property_id from public.tenants
      where id = ${result.matched_tenant_id} and user_id = ${owner.user_id}
      limit 1
    `
    const propertyId = tenantRows[0]?.property_id
    if (propertyId) {
      const existing = await sql`
        select id from public.rent_payments
        where user_id = ${owner.user_id} and reference_number = ${body.TransID}
        limit 1
      `
      if (existing.length) {
        matchedPaymentId = existing[0].id as string
      } else {
        const inserted = await sql`
          insert into public.rent_payments (
            user_id, tenant_id, property_id, amount, due_date, paid_date, payment_date,
            status, payment_method, reference_number, notes
          ) values (
            ${owner.user_id}, ${result.matched_tenant_id}, ${propertyId},
            ${Number(body.TransAmount)}, current_date, current_date, current_date,
            'paid', 'mpesa', ${body.TransID},
            ${"Auto-reconciled via " + result.match_method + " (TransID " + body.TransID + ")"}
          )
          returning id
        `
        matchedPaymentId = (inserted[0]?.id as string) || null
      }
    } else {
      decision = "unmatched"
      console.warn("[c2b] matched tenant has no linked property; payment requires review", {
        transactionId: body.TransID,
        tenantId: result.matched_tenant_id,
      })
    }
  }

  if (matchedPaymentId) {
    await sql`update public.c2b_transactions set matched_payment_id = ${matchedPaymentId}, match_status = 'matched' where id = ${c2bId}`
  } else if (decision === "unmatched" && result.matched_tenant_id) {
    await sql`update public.c2b_transactions set match_status = 'unmatched' where id = ${c2bId}`
  }

  const auditRows = await sql`select id from public.reconciliation_audit where c2b_transaction_id = ${c2bId} limit 1`
  if (!auditRows.length) {
    await sql`
      insert into public.reconciliation_audit (
        user_id, c2b_transaction_id, decision, matched_tenant_id, matched_payment_id, confidence, notes
      ) values (
        ${owner.user_id}, ${c2bId}, ${decision},
        ${decision === "matched" ? result.matched_tenant_id : null},
        ${matchedPaymentId}, ${result.match_confidence}, ${result.notes}
      )
    `
  }

  if (isNewTransaction) {
    await sql`
      update public.paybills
      set matched_count = matched_count + ${matchedPaymentId ? 1 : 0},
          unmatched_count = unmatched_count + ${matchedPaymentId ? 0 : 1},
          last_payment_at = now()
      where id = ${owner.paybill_id}
    `
  }
}

async function persistSupabase(args: {
  body: C2BConfirmationRequest
  txn: C2BTransaction
  owner: { user_id: string; paybill_id: string }
  result: ReturnType<typeof reconcile>
}) {
  // Daraja callbacks have no user session. Use the service role explicitly;
  // falling back to an anonymous cookie client silently loses writes under RLS.
  const supa = createServiceClient()
  if (!supa) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required for C2B callback persistence")

  const { data: priorC2B, error: priorErr } = await supa
    .from("c2b_transactions")
    .select("id")
    .eq("trans_id", args.body.TransID)
    .maybeSingle()
  if (priorErr) throw priorErr
  const isNewTransaction = !priorC2B

  const { data: c2bRow, error: txnErr } = await supa
    .from("c2b_transactions")
    .upsert({
      user_id: args.owner.user_id,
      paybill_id: args.owner.paybill_id,
      transaction_type: args.body.TransactionType || null,
      trans_id: args.body.TransID,
      trans_time: args.body.TransTime,
      trans_amount: Number(args.body.TransAmount),
      business_short_code: args.body.BusinessShortCode,
      bill_ref_number: args.body.BillRefNumber || null,
      invoice_number: args.body.InvoiceNumber || null,
      msisdn: args.body.MSISDN || null,
      first_name: args.body.FirstName || null,
      middle_name: args.body.MiddleName || null,
      last_name: args.body.LastName || null,
      match_status: args.result.matched_tenant_id ? "matched" : "unmatched",
      match_method: args.result.match_method,
      match_confidence: args.result.match_confidence,
      matched_tenant_id: args.result.matched_tenant_id,
      raw: args.body,
    }, { onConflict: "trans_id" })
    .select("id")
    .single()
  if (txnErr || !c2bRow) throw new Error("Could not persist C2B transaction: " + (txnErr?.message || "missing row id"))

  let matchedPaymentId: string | null = null
  let decision = args.result.matched_tenant_id ? "matched" : "unmatched"
  if (args.result.matched_tenant_id) {
    const { data: tenant, error: tenantErr } = await supa
      .from("tenants")
      .select("property_id")
      .eq("id", args.result.matched_tenant_id)
      .eq("user_id", args.owner.user_id)
      .maybeSingle()
    if (tenantErr) throw tenantErr

    if (tenant?.property_id) {
      const { data: existing, error: existingErr } = await supa
        .from("rent_payments")
        .select("id")
        .eq("user_id", args.owner.user_id)
        .eq("reference_number", args.body.TransID)
        .maybeSingle()
      if (existingErr) throw existingErr

      if (existing) {
        matchedPaymentId = existing.id
      } else {
        const today = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Africa/Nairobi",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date())
        const { data: payment, error: payErr } = await supa
          .from("rent_payments")
          .insert({
            user_id: args.owner.user_id,
            tenant_id: args.result.matched_tenant_id,
            property_id: tenant.property_id,
            amount: Number(args.body.TransAmount),
            due_date: today,
            paid_date: today,
            payment_date: today,
            status: "paid",
            payment_method: "mpesa",
            reference_number: args.body.TransID,
            notes: "Auto-reconciled via " + args.result.match_method + " (TransID " + args.body.TransID + ")",
          })
          .select("id")
          .single()
        if (payErr) throw payErr
        matchedPaymentId = payment.id
      }
    } else {
      decision = "unmatched"
      console.warn("[c2b] matched tenant has no linked property; payment requires review", {
        transactionId: args.body.TransID,
        tenantId: args.result.matched_tenant_id,
      })
    }
  }

  if (matchedPaymentId) {
    const { error } = await supa
      .from("c2b_transactions")
      .update({ matched_payment_id: matchedPaymentId, match_status: "matched" })
      .eq("id", c2bRow.id)
    if (error) throw error
  } else if (decision === "unmatched" && args.result.matched_tenant_id) {
    const { error } = await supa
      .from("c2b_transactions")
      .update({ match_status: "unmatched" })
      .eq("id", c2bRow.id)
    if (error) throw error
  }

  const { data: priorAudit, error: auditLookupErr } = await supa
    .from("reconciliation_audit")
    .select("id")
    .eq("c2b_transaction_id", c2bRow.id)
    .limit(1)
  if (auditLookupErr) throw auditLookupErr
  if (!priorAudit?.length) {
    const { error: auditErr } = await supa.from("reconciliation_audit").insert({
      user_id: args.owner.user_id,
      c2b_transaction_id: c2bRow.id,
      decision,
      matched_tenant_id: decision === "matched" ? args.result.matched_tenant_id : null,
      matched_payment_id: matchedPaymentId,
      confidence: args.result.match_confidence,
      notes: args.result.notes,
    })
    if (auditErr) throw auditErr
  }

  if (isNewTransaction) {
    const { error: counterErr } = await supa.rpc("bump_paybill_counters", {
      p_paybill_id: args.owner.paybill_id,
      p_matched: Boolean(matchedPaymentId),
    })
    if (counterErr) console.warn("[c2b] bump_paybill_counters failed", counterErr.message)
  }
}
