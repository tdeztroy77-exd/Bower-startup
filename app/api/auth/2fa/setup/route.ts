import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { generateSecret } from "@/lib/totp"
import { encryptField, isFieldEncryptionConfigured, decryptField } from "@/lib/crypto/field-encryption"

export const runtime = "nodejs"

export async function POST() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const secret = generateSecret()
  const stored = isFieldEncryptionConfigured() ? encryptField(secret, { context: "user_two_factor.secret" }) : secret

  const { error } = await supabase.from("user_two_factor").upsert(
    { user_id: user.id, secret: stored, enabled: false, backup_codes: [], updated_at: new Date().toISOString() },
    { onConflict: "user_id" },
  )
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const issuer = "Bower"
  const account = user.email || user.id
  const otpauth = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`

  return NextResponse.json({ secret, otpauth })
}
