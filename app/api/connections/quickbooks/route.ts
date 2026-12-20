import { NextResponse, type NextRequest } from "next/server"
import { cookies } from "next/headers"
import { createClient } from "@/lib/supabase/server"
import { randomBytes } from "node:crypto"

export const runtime = "nodejs"

const AUTH_URL = "https://appcenter.intuit.com/connect/oauth2"
const SCOPES = "com.intuit.quickbooks.accounting"

export async function GET(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    const loginUrl = new URL("/auth/login", request.url)
    loginUrl.searchParams.set("next", "/dashboard/settings?section=admin-connections")
    return NextResponse.redirect(loginUrl)
  }

  const state = randomBytes(24).toString("hex")
  const cookieStore = await cookies()
  cookieStore.set("oauth_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 })

  const redirectUri = `${new URL(request.url).origin}/api/connections/quickbooks/callback`
  const params = new URLSearchParams({
    client_id: process.env.QUICKBOOKS_CLIENT_ID || "",
    scope: SCOPES,
    redirect_uri: redirectUri,
    response_type: "code",
    state,
  })

  return NextResponse.redirect(`${AUTH_URL}?${params.toString()}`)
}
