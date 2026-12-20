import { NextResponse, type NextRequest } from "next/server"
import { cookies } from "next/headers"
import { createClient } from "@/lib/supabase/server"
import { encryptField, isFieldEncryptionConfigured } from "@/lib/crypto/field-encryption"

export const runtime = "nodejs"

const TOKEN_URL = "https://oauth2.googleapis.com/token"
const USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo"

export async function GET(request: NextRequest) {
  const url = new URL(request.url)
  const code = url.searchParams.get("code")
  const state = url.searchParams.get("state")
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

  const redirectUri = `${url.origin}/api/connections/google/callback`

  let tokenData: any
  try {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID || "",
        client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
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
  const scope = tokenData.scope as string | undefined
  const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString()

  // Fetch account email
  let accountEmail: string | null = null
  try {
    const uiRes = await fetch(USERINFO_URL, { headers: { Authorization: `Bearer ${accessToken}` } })
    const ui = await uiRes.json()
    accountEmail = ui?.email || null
  } catch {
    // ignore
  }

  const encrypt = (val: string | null | undefined) => {
    if (!val) return null
    if (isFieldEncryptionConfigured()) {
      try {
        return encryptField(val, { context: "oauth_connections.token" })
      } catch {
        return val
      }
    }
    return val
  }

  const { error: dbError } = await supabase
    .from("oauth_connections")
    .upsert(
      {
        user_id: user.id,
        provider: "google",
        account_email: accountEmail,
        access_token: encrypt(accessToken),
        refresh_token: encrypt(refreshToken ?? null),
        expires_at: expiresAt,
        scope: scope ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,provider" },
    )

  if (dbError) {
    console.error("[connections] upsert failed", dbError.message)
    return fail("storage_failed")
  }

  const redirect = new URL("/dashboard/settings?section=admin-connections", url.origin)
  redirect.searchParams.set("connected", "google")
  return NextResponse.redirect(redirect)
}
