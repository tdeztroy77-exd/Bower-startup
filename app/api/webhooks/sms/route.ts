import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { timingSafeEqualString } from "@/lib/crypto/field-encryption"
import { checkRateLimit, clientIdentifier } from "@/lib/api/rate-limit"
import { encryptRow } from "@/lib/crypto/pii-columns"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Africa's Talking delivery receipts.
 *
 * Configure this URL as the delivery callback on the Africa's Talking
 * dashboard: https://<app>/api/webhooks/sms?secret=<SMS_WEBHOOK_SECRET>
 *
 * A receipt moves a message from `sent` to `delivered` or `failed`. It never
 * downgrades a message that is already delivered, and an unknown message id
 * is ignored rather than treated as an error.
 */
function authorised(request: NextRequest): boolean {
  const expected = process.env.SMS_WEBHOOK_SECRET?.trim()
  // Fail closed in production: an unset secret must not open the endpoint.
  if (!expected) return process.env.NODE_ENV !== "production"
  const supplied =
    request.nextUrl.searchParams.get("secret") ||
    request.headers.get("x-sms-webhook-secret") ||
    ""
  return timingSafeEqualString(supplied, expected)
}

function mapStatus(raw: string): "delivered" | "failed" | null {
  const value = raw.trim().toLowerCase()
  if (["success", "delivered", "sent"].includes(value)) return "delivered"
  if (["failed", "rejected", "absentsubscriber", "expired", "undeliverable"].includes(value)) return "failed"
  return null
}

export async function POST(request: NextRequest) {
  const limit = await checkRateLimit(`sms-webhook:${clientIdentifier(request)}`, 120, 60_000)
  if (!limit.ok) return NextResponse.json({ error: "Too many requests" }, { status: 429 })
  if (!authorised(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  let payload: Record<string, string> = {}
  try {
    const type = request.headers.get("content-type") || ""
    if (type.includes("application/json")) {
      const body = await request.json()
      payload = Object.fromEntries(
        Object.entries(body || {}).map(([key, value]) => [key, value == null ? "" : String(value)]),
      )
    } else {
      const form = await request.formData()
      payload = Object.fromEntries(
        Array.from(form.entries()).map(([key, value]) => [key, typeof value === "string" ? value : ""]),
      )
    }
  } catch {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 })
  }

  const ref = String(payload.id ?? payload.messageId ?? payload.message_id ?? "").trim()
  const rawStatus = String(payload.status ?? payload.deliveryStatus ?? "")
  if (!ref) return NextResponse.json({ error: "Missing message id" }, { status: 400 })
  const status = mapStatus(rawStatus)
  if (!status) return NextResponse.json({ ok: true, ignored: rawStatus || "empty" })

  const service = createServiceClient()
  if (!service) return NextResponse.json({ error: "Database not configured" }, { status: 503 })

  const { data: row, error } = await service
    .from("sms_messages")
    .select("id, status")
    .eq("provider_ref", ref)
    .maybeSingle()
  if (error) return NextResponse.json({ error: "Could not read the message log" }, { status: 500 })
  if (!row) return NextResponse.json({ ok: true, matched: 0 })
  if (row.status === "delivered") return NextResponse.json({ ok: true, matched: 1, unchanged: true })

  const patch: Record<string, unknown> = { status }
  if (status === "delivered") patch.delivered_at = new Date().toISOString()
  if (status === "failed") {
    patch.error = String(payload.failureReason ?? payload.failure_reason ?? "Gateway reported a failed delivery").slice(0, 300)
  }
  const { error: updateError } = await service.from("sms_messages").update(encryptRow("sms_messages", patch)).eq("id", row.id)
  if (updateError) return NextResponse.json({ error: "Could not update the message log" }, { status: 500 })
  return NextResponse.json({ ok: true, matched: 1, status })
}

export async function GET() {
  return NextResponse.json({ ok: true, endpoint: "sms delivery receipts" })
}
