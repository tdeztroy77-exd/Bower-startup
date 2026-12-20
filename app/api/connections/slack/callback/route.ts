import { NextResponse, type NextRequest } from "next/server"
import { cookies } from "next/headers"
import { createClient } from "@/lib/supabase/server"
import { encryptField, isFieldEncryptionConfigured } from "@/lib/crypto/field-encryption"

export const runtime = "nodejs"

const TOKEN_URL = "https://slack.com/api/oauth.v2.access"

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

  const redirectUri = `${url.origin}/api/connections/slack/callback`

  let tokenData: any
  try {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.SLACK_CLIENT_ID || "",
        client_secret: process.env.SLACK_CLIENT_SECRET || "",
        redirect_uri: redirectUri,
      }),
    })
    tokenData = await res.json()
    if (!res.ok || !tokenData.ok) return fail(tokenData?.error || "token_exchange_failed")
  } catch {
    return fail("token_exchange_failed")
  }

  const accessToken = (tokenData.access_token || tokenData.authed_user?.access_token) as string
  const scope = tokenData.scope as string | undefined
  const teamName = tokenData.team?.name as string | undefined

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
      provider: "slack",
      account_email: teamName || null,
      access_token: encrypt(accessToken),
      refresh_token: null,
      expires_at: null,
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
  redirect.searchParams.set("connected", "slack")
  return NextResponse.redirect(redirect)
}
