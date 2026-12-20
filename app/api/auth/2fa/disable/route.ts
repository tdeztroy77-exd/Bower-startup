import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { verifyTotp } from "@/lib/totp"
import { decryptField, isFieldEncryptionConfigured } from "@/lib/crypto/field-encryption"

export const runtime = "nodejs"

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const body = await request.json().catch(() => ({}))
  const code = typeof body?.code === "string" ? body.code : ""
  if (!code) return NextResponse.json({ error: "Code is required" }, { status: 400 })

  const { data } = await supabase.from("user_two_factor").select("secret, enabled").eq("user_id", user.id).maybeSingle()
  if (!data?.secret) return NextResponse.json({ error: "Not set up" }, { status: 400 })

  let secret = data.secret as string
  if (isFieldEncryptionConfigured()) {
    try { secret = decryptField(secret, { context: "user_two_factor.secret" }) } catch { /* keep */ }
  }

  // Accept either TOTP code or a backup code
  let valid = verifyTotp(secret, code)
  if (!valid) {
    const { data: row } = await supabase.from("user_two_factor").select("backup_codes").eq("user_id", user.id).maybeSingle()
    const codes = (row?.backup_codes as string[]) || []
    if (codes.includes(code)) {
      valid = true
      await supabase.from("user_two_factor").update({ backup_codes: codes.filter((c) => c !== code) }).eq("user_id", user.id)
    }
  }

  if (!valid) return NextResponse.json({ error: "Invalid code" }, { status: 400 })

  await supabase.from("user_two_factor").delete().eq("user_id", user.id)
  return NextResponse.json({ ok: true })
}
