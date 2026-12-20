import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { verifyTotp } from "@/lib/totp"
import { decryptField, isFieldEncryptionConfigured } from "@/lib/crypto/field-encryption"
import { randomBytes } from "node:crypto"

export const runtime = "nodejs"

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const body = await request.json().catch(() => ({}))
  const code = typeof body?.code === "string" ? body.code : ""
  if (!code) return NextResponse.json({ error: "Code is required" }, { status: 400 })

  const { data, error } = await supabase.from("user_two_factor").select("secret").eq("user_id", user.id).maybeSingle()
  if (error || !data?.secret) return NextResponse.json({ error: "Not set up" }, { status: 400 })

  let secret = data.secret as string
  if (isFieldEncryptionConfigured()) {
    try { secret = decryptField(secret, { context: "user_two_factor.secret" }) } catch { /* keep */ }
  }

  if (!verifyTotp(secret, code)) return NextResponse.json({ error: "Invalid code" }, { status: 400 })

  const backupCodes = Array.from({ length: 10 }, () => randomBytes(4).toString("hex"))
  const { error: upErr } = await supabase.from("user_two_factor").update({
    enabled: true,
    backup_codes: backupCodes,
    updated_at: new Date().toISOString(),
  }).eq("user_id", user.id)
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 })

  return NextResponse.json({ ok: true, backupCodes })
}
