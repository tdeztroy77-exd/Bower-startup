import { NextResponse, type NextRequest } from "next/server"
import { cookies } from "next/headers"
import { createClient } from "@/lib/supabase/server"
import { encryptField, isFieldEncryptionConfigured } from "@/lib/crypto/field-encryption"

export const runtime = "nodejs"

const TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer"

export async function GET(request: NextRequest) {
  const url = new URL(request.url)
  const code = url.searchParams.get("code")
  const state = url.searchParams.get("state")
  const realmId = url.searchParams.get("realmId")
  const error = url.searchParams.get("error")

  const cookieStore = await cookies()
  const savedState = cookieStore.get("oauth_state")?.value
  cookieStore.delete("oauth_state")

  const fail = (msg: string) => {
    const redirect = new URL("/dashboard/settings?section=admin-connections", url.origin)
    redirect.searchParams.set("error", msg)
    return NextResponse.redirect(redirect)
  }

  if (error) return fail(error)
  if (!code || !state || !savedState || state !== savedState) return fail("invalid_state")

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail("unauthorized")

  const redirectUri = `${url.origin}/api/connections/quickbooks/callback`

  let tokenData: any
  try {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${Buffer.from(`${process.env.QUICKBOOKS_CLIENT_ID}:${process.env.QUICKBOOKS_CLIENT_SECRET}`).toString("base64")}`,
      },
      body: new URLSearchParams({
        code,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    })
    tokenData = await res.json()
    if (!res.ok) return fail(tokenData?.error || "token_exchange_failed")
  } catch {
    return fail("token_exchange_failed")
  }

  const accessToken = tokenData.access_token as string
  const refreshToken = tokenData.refresh_token as string | undefined
  const expiresIn = Number(tokenData.expires_in || 3600)
  const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString()

  const encrypt = (val: string | null | undefined) => {
    if (!val) return null
    if (isFieldEncryptionConfigured()) {
      try { return encryptField(val, { context: "oauth_connections.token" }) } catch { return val }
    }
    return val
  }

  const { error: dbError } = await supabase.from("oauth_connections").upsert(
    {
      user_id: user.id,
      provider: "quickbooks",
      account_email: realmId || null,
      access_token: encrypt(accessToken),
      refresh_token: encrypt(refreshToken ?? null),
      expires_at: expiresAt,
      scope: "com.intuit.quickbooks.accounting",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,provider" },
  )

  if (dbError) {
    console.error("[connections] upsert failed", dbError.message)
    return fail("storage_failed")
  }

  const redirect = new URL("/dashboard/settings?section=admin-connections", url.origin)
  redirect.searchParams.set("connected", "quickbooks")
  return NextResponse.redirect(redirect)
}
