import { type NextRequest } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { decryptRow } from "@/lib/crypto/pii-columns"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * GET /api/paybill/stream
 *
 * Server-Sent Events stream of new C2B transactions for the current
 * user. Clients open an EventSource on this URL; the server polls
 * every 2 seconds and emits any new transactions since the last
 * seen TransID. Auto-closes after 5 minutes to keep idle connections
 * from leaking.
 */
export async function GET(_request: NextRequest) {
  const supa = await createClient()
  const {
    data: { user },
  } = await supa.auth.getUser()
  if (!user) {
    return new Response("Unauthorized", { status: 401 })
  }

  const encoder = new TextEncoder()
  let lastSeen: string | null = null
  let closed = false
  let interval: ReturnType<typeof setInterval> | null = null
  let timeout: ReturnType<typeof setTimeout> | null = null

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(`event: ${event}\n`))
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`))
        } catch {/* connection closed */}
      }

      // Initial hello
      send("hello", { user: user.id, ts: new Date().toISOString() })

      interval = setInterval(async () => {
        if (closed) return
        try {
          const rows = await pollNewTransactions(user.id, lastSeen)
          if (rows.length > 0) {
            lastSeen = rows[0].trans_id
            for (const r of rows) send("c2b", r)
            send("ping", { count: rows.length, lastSeen, ts: new Date().toISOString() })
          } else {
            send("ping", { ts: new Date().toISOString() })
          }
        } catch (err) {
          send("error", { message: err instanceof Error ? err.message : "poll failed" })
        }
      }, 2000)

      // Auto-close after 5 min
      timeout = setTimeout(() => {
        send("bye", { reason: "idle-timeout" })
        if (interval !== null) clearInterval(interval)
        try { controller.close() } catch {/* already closed */}
        closed = true
      }, 5 * 60 * 1000)

    },
    cancel() {
      closed = true
      if (interval !== null) clearInterval(interval)
      if (timeout !== null) clearTimeout(timeout)
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  })
}

type C2BRow = {
  trans_id: string
  trans_time: string
  trans_amount: number
  business_short_code: string
  bill_ref_number: string
  msisdn: string
  first_name: string
  last_name: string
  match_status: string
  match_method: string | null
  match_confidence: number | null
  matched_tenant_id: string | null
  created_at: string
}

async function pollNewTransactions(userId: string, after: string | null): Promise<C2BRow[]> {
  const supa = await createClient()
  let query = supa
    .from("c2b_transactions")
    .select("trans_id, trans_time, trans_amount, business_short_code, bill_ref_number, msisdn, first_name, last_name, match_status, match_method, match_confidence, matched_tenant_id, created_at, paybill_id, paybills!inner(user_id)")
    .eq("paybills.user_id", userId)
    .order("trans_id", { ascending: false })
    .limit(20)
  if (after) query = query.gt("trans_id", after)

  const { data, error } = await query
  if (error) throw new Error(`Could not poll C2B transactions: ${error.message}`)
  return (data ?? []).map((source: any) => {
    const row = decryptRow("c2b_transactions", source)
    return ({
    trans_id: row.trans_id,
    trans_time: row.trans_time,
    trans_amount: Number(row.trans_amount),
    business_short_code: row.business_short_code,
    bill_ref_number: row.bill_ref_number,
    msisdn: row.msisdn,
    first_name: row.first_name,
    last_name: row.last_name,
    match_status: row.match_status,
    match_method: row.match_method,
    match_confidence: row.match_confidence == null ? null : Number(row.match_confidence),
    matched_tenant_id: row.matched_tenant_id,
    created_at: row.created_at,
  })})
}
